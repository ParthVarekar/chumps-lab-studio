"""Local Qwen routing in the gateway: OpenRouter request fields translate to llama.cpp's (offline, no server needed)."""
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
