# Orbita Model — self-hosted inference

This directory contains a reproducible **self-hosted inference proof of concept** for Orbita AI. It runs open model weights on hardware controlled by the operator. It does not call Gemini, OpenAI, Claude, Groq, or a hosted model API.

## Initial model

- Repository: `ggml-org/Qwen3-1.7B-GGUF`
- Quantization: `Q4_K_M`
- Approximate weight file size: 1.28 GB
- License: Apache-2.0 (see the model card)
- Runtime: `llama.cpp` HTTP server
- API: OpenAI-compatible Chat Completions endpoint
- Configured context: 4096 tokens to reduce memory pressure on the test PC

The model is text-only; image understanding is not supported. Images must not be sent to this model. PDF files require a separately implemented local text-extraction pipeline before their text can be sent to the model.

This is not a model trained by Orbita. Orbita's proprietary work is the inference orchestration, context, memory, tool permissions, and application layer. Training or fine-tuning a distinct Orbita model is a separate project requiring authorized datasets, evaluation, and compute.

## Hardware expectations

The target test computer reports an Intel Core i5-10210U, 7.8 GB RAM, Intel UHD integrated graphics, and 22.1 GB free on drive C:. Qwen3-1.7B Q4_K_M is a smaller candidate than the previous 4B model, but 7.8 GB RAM is still constrained. CPU inference may be slow, Windows and other applications consume memory, and successful startup is not guaranteed. Close unnecessary applications before testing and stop if Windows becomes unstable or memory pressure is excessive. Do not download the model until the operator confirms the connection is not metered.

The model download is approximately 1.28 GB, plus the llama.cpp runtime/container downloads. Subsequent local runs can reuse the cache. Local inference uses the computer's CPU/RAM and electricity, not an external AI API quota.

## Option A — Windows native install

Install llama.cpp using Windows Package Manager:

```powershell
winget install llama.cpp
```

Open a new PowerShell window, then start the local server:

```powershell
llama serve -hf ggml-org/Qwen3-1.7B-GGUF:Q4_K_M --alias Orbita-Qwen3-1.7B --host 127.0.0.1 --port 8000 -c 4096 --jinja
```

For local-only testing this binds to loopback. Do not change the host to `0.0.0.0` or expose this port to the public Internet. For authenticated server testing, add `--api-key` with a locally generated secret and keep that secret out of Git and screenshots.

## Option B — Docker Compose

Prerequisites: Docker Desktop with its Linux container engine enabled.

From the repository root:

```powershell
cd inference
Copy-Item .env.example .env
```

Edit `.env` and replace the placeholder with a long random local test secret. Then start the server:

```powershell
docker compose up -d
docker compose logs -f model
```

The first start downloads the model. The Compose configuration binds port 8000 to loopback only and persists the model cache in a Docker volume.

## Local smoke test

With the server running, open a second PowerShell window and set the same local test values:

```powershell
$env:ORBITA_MODEL_BASE_URL = "http://127.0.0.1:8000"
$env:ORBITA_MODEL_API_KEY = "the-same-local-test-secret"
$env:ORBITA_MODEL_NAME = "Orbita-Qwen3-1.7B"
node inference/smoke-test.js
```

The script verifies authentication, checks that a model is loaded, sends a real prompt, and fails if the model returns an empty completion. It does not expose the API key. Run it only against an inference endpoint you control.

## Connecting Vercel — not enabled by this POC

The local URL `http://127.0.0.1:8000` is reachable only from the same computer. A Vercel Function cannot use a developer laptop's loopback address. Connecting a remote Vercel deployment requires a separately secured, reachable HTTPS endpoint or supported private network path. Do not expose the llama.cpp port directly to the public Internet.

The adapter expects these server-side-only variables after a secure endpoint exists:

- `ORBITA_AI_PROVIDER=orbita`
- `ORBITA_MODEL_BASE_URL=https://<your-controlled-model-host>` (origin only)
- `ORBITA_MODEL_NAME=Orbita-Qwen3-1.7B`
- `ORBITA_MODEL_API_KEY=<server-secret>`

Never put the API key in browser code, HTML, public environment variables, Git commits, screenshots, or logs.

## Current integration status

The adapter and configuration tests are in the Orbita AI Core foundation pull request. The existing `/api/chat` and `/api/memory` handlers still contain Gemini-specific code on the current production branch. This Compose file does **not** switch production traffic and does not claim that chat or memory has already migrated.

The next integration stage must migrate chat and memory, preserve authentication/quotas/history/streaming, and replace the Gemini-specific attachment pipeline. Since Qwen3-1.7B is text-only, image understanding must not be advertised or routed to it. Keep the existing production path unchanged until regression tests pass and the inference endpoint has been provisioned and approved.

## References

- Model card and file size: https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF
- llama.cpp server documentation: https://github.com/ggml-org/llama.cpp/tree/master/tools/server
- llama.cpp Docker documentation: https://github.com/ggml-org/llama.cpp/blob/master/docs/docker.md
