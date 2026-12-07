"""Local Qwen routing in the gateway: OpenRouter request fields translate to llama.cpp's (offline, no server needed)."""
from unittest.mock import Mock, patch

from cls_sidecar import gateway
from cls_sidecar.gateway import to_local_params


def test_reasoning_off_and_on():
    assert to_local_params({"reasoning": {"enabled": False}, "max_tokens": 100})["reasoning_effort"] == "off"
    on = to_local_params({"reasoning": {"effort": "low"}, "max_tokens": 100})
    assert on["reasoning_effort"] == "low" and on["max_tokens"] == 4100  # room to think
    assert to_local_params({"reasoning": {"effort": "high"}})["reasoning_effort"] == "high"


def test_openrouter_only_fields_dropped_and_cache_on():
    p = to_local_params({"provider": {"order": ["x"]}, "transforms": [], "fallback_model": "m", "temperature": 0.3, "tools": [1]})
    assert "provider" not in p and "transforms" not in p and "fallback_model" not in p
    assert p["temperature"] == 0.3 and p["tools"] == [1] and p["cache_prompt"] is True and p["reasoning_effort"] == "off"


def test_qwen_only_skips_cloud_credentials():
    with patch.object(gateway, "AI_MODE", "qwen"), patch.object(gateway, "resolve_api_key") as key, \
         patch.object(gateway, "local_model_id", return_value="qwen") as model, patch.object(gateway.httpx, "Client"):
        with gateway.OpenRouterGateway(api_key="unused") as gw:
            assert gw._client is None and gw.local_model == "qwen"
        model.return_value = None
        try:
            gateway.OpenRouterGateway()
        except gateway.GatewayError as exc:
            assert "local Qwen server is unavailable" in str(exc)
        else:
            raise AssertionError("local-only mode must fail when Qwen is down")
        key.assert_not_called()


def test_configured_qwen_alias_wins_over_discovery():
    response = Mock(status_code=200)
    response.json.return_value = {"data": [{"id": "discovered-model"}]}
    with patch.object(gateway, "AI_MODE", "qwen"), patch.object(gateway, "QWEN_MODEL", "configured-alias"), \
         patch.dict(gateway.os.environ, {"CLS_FORCE_CPU": "0"}), patch.object(gateway.httpx, "get", return_value=response):
        assert gateway.local_model_id() == "configured-alias"


def test_local_planner_keeps_the_transcript_prefix_and_omits_optional_fields():
    from cls_sidecar import planner

    gw = Mock(spec=gateway.OpenRouterGateway)
    gw.local_model = "qwen"
    gw.call_tool_json.side_effect = [
        ({"beats": [{"first_word": 0, "intent": "Explain loops", "pacing": "standard", "tone": "neutral"}]}, {}),
        ({"visuals": [{"beat": 0, "device": "title", "anchor_word": 0, "text": "Loops", "reason": "Topic"}]}, {}),
    ]
    words = [{"text": "Loops", "start": 0.1, "end": 0.4}]
    with patch.object(planner, "_system_prompt", return_value="House style"):
        sheet, _ = planner.plan_beats(gw, words)
        plan, _ = planner.plan_visuals(gw, words, sheet, {"elements": []})
    beat_call, visual_call = gw.call_tool_json.call_args_list
    assert beat_call.args[1][:-1] == visual_call.args[1][:-1]
    assert beat_call.kwargs["name"] == "submit_beat_sheet" and visual_call.kwargs["name"] == "submit_visual_plan"
    assert visual_call.kwargs["reasoning"] == {"enabled": False}
    visual_schema = visual_call.kwargs["schema"]["properties"]["visuals"]["items"]
    assert "anchor_word" in visual_schema["required"] and "brand" not in visual_schema["required"]
    assert plan.visuals[0].brand is None


def test_local_planner_retries_incomplete_tool_arguments():
    from cls_sidecar import planner

    gw = Mock(spec=gateway.OpenRouterGateway)
    gw.local_model = "qwen"
    gw.call_tool_json.side_effect = [gateway.GatewayError("model returned no tool call (finish_reason=length)"), ({"beats": []}, {})]
    with patch.object(planner, "_system_prompt", return_value="House style"):
        sheet, _ = planner.plan_beats(gw, [{"text": "Loops", "start": 0.1}])
    assert sheet.beats[0].first_word == 0
    assert gw.call_tool_json.call_count == 2
    assert gw.call_tool_json.call_args.kwargs["reasoning"] == {"effort": "low"}
