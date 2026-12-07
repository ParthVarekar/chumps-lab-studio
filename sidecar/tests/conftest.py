"""Test-wide settings. The gateway routes to a local Qwen server when one is running (CLS_AI=auto); the gateway tests mock the cloud client,
so they pin the cloud route to stay deterministic on a machine where Qwen happens to be up."""
import os

os.environ.setdefault("CLS_AI", "cloud")
