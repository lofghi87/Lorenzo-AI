# Orbita Model — self-hosted inference

This directory contains a reproducible **self-hosted inference proof of concept** for Orbita AI. It runs open model weights on hardware controlled by the operator. It does not call Gemini, OpenAI, Claude, Groq, or a hosted model API.

## Model and hardware

Initial candidate: `Qwen/Qwen4-35B-A3B`, an open-weight model distributed under Apache-2.0 according to its model card. The upstream vLLM recipe currently targets a single NVIDIA H200 with 141 GB of memory for the BF16 configuration. Actual requirements depend on quantization, context length, concurrency, and runtime version; do not assume that a smaller GPU will work without a benchmark.

This is not a model trained by Orbita. It is the first self-hosted model candidate. Orbita's proprietary work is initially the inference orchestration, context, memory, tool permissions, and application layer. Training or fine-tuning a distinct Orbita model is a later project requiring authorized datasets, evaluation, and compute.

## Prerequisites

- Linux host with a supported NVIDIA GPU and compatible NVIDIA drivers.
- Docker Engine and Docker Compose v2.
- NVIDIA Container Toolkit configured for Docker.
- Enough GPU memory and system RAM for the selected checkpoint and requested context.
- A strong random API key for the inference endpoint.

No GPU is started by GitHub, Vercel, or this repository. Running this Compose project consumes the hardware on the machine where the operator starts it.

## Local deployment

From the repository root, enter the inference directory:

```sh
cd inference
```

Then:

1. Copy the example environment file: `cp .env.example .env`.
2. Replace `ORBITA_MODEL_API_KEY` in `.env` with a long random secret. Never commit `.env`.
3. Start the model: `docker compose up -d`.
4. Follow startup and model-loading logs: `docker compose logs -f model`.
5. Check the model endpoint:

```sh
curl http://127.0.0.1:8000/v1/models \
  -H "Authorization: Bearer $ORBITA_MODEL_API_KEY"
```

For a real non-streaming generation test (not just an endpoint health check), configure the same values in the shell and run:

```sh
ORBITA_MODEL_BASE_URL=http://127.0.0.1:8000 \
ORBITA_MODEL_API_KEY="$ORBITA_MODEL_API_KEY" \
ORBITA_MODEL_NAME=Qwen/Qwen4-35B-A3B \
node inference/smoke-test.js
```

The script verifies authentication, checks that a model is loaded, sends a minimal prompt, and fails if the model returns an empty completion. It does not expose the API key. Run it only against an inference endpoint you control.

The first start downloads the weights and can take significant time and disk space. The Compose configuration binds port 8000 to loopback only; this deliberately prevents direct public access.

## Connecting Vercel

The local URL `http://127.0.0.1:8000` is only for local testing. A Vercel Function cannot use a developer laptop's loopback address. For a real deployment, place the inference host behind a controlled HTTPS endpoint or supported private network path. Require authentication, restrict ingress, apply request/time/token limits, and do not expose the vLLM port directly to the public Internet.

After the model host has been deployed and tested, configure these **server-side only** variables in the appropriate Vercel project/environment:

- `ORBITA_AI_PROVIDER=orbita`
- `ORBITA_MODEL_BASE_URL=https://<your-controlled-model-host>` (origin only; no `/v1` path)
- `ORBITA_MODEL_NAME=Qwen/Qwen4-35B-A3B`
- `ORBITA_MODEL_API_KEY=<same-secret-as-the-inference-server>`

The application adapter appends `/v1/chat/completions`. Never place the API key in browser code, HTML, public environment variables, Git commits, screenshots, or logs.

## Current integration status

The adapter and configuration tests are in the Orbita AI Core foundation pull request. The existing `/api/chat` and `/api/memory` handlers still contain Gemini-specific code on the current production branch. This Compose file does **not** switch production traffic and does not claim that chat or memory has already migrated.

The next integration stage must migrate the chat and memory handlers, preserve authentication/quotas/history/streaming, and replace the Gemini-specific attachment pipeline. In particular, image input must be converted to the model's supported multimodal format and PDF text extraction must run locally. Keep the existing production path unchanged until those regression tests pass and the inference endpoint has been provisioned and approved.

## References

- Model card: https://huggingface.co/Qwen/Qwen4-35B-A3B
- Official Qwen4 serving recipes: https://github.com/QwenLM/Qwen4
- vLLM Docker deployment: https://docs.vllm.ai/en/latest/deployment/docker/
