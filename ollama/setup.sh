#!/usr/bin/env bash
# Builds the local "aurus" chat model. Run from the repo root:
#   bash ollama/setup.sh                 # base model qwen2.5:3b
#   bash ollama/setup.sh qwen2.5:1.5b    # smaller, for machines under 8 GB RAM
set -euo pipefail
BASE="${1:-qwen2.5:3b}"
HERE="$(cd "$(dirname "$0")" && pwd)"

if ! command -v ollama >/dev/null; then
  echo "Ollama is not installed. Install it from https://ollama.com/download, then run this again." >&2
  exit 1
fi
if ! curl -sf http://127.0.0.1:11434/api/tags >/dev/null; then
  echo "Starting the Ollama server..."
  (ollama serve >/tmp/ollama.log 2>&1 &)
  for _ in $(seq 1 20); do curl -sf http://127.0.0.1:11434/api/tags >/dev/null && break; sleep 0.5; done
fi

echo "Downloading the base model $BASE (about 1-2 GB, once)..."
ollama pull "$BASE"
TMP="$(mktemp)"
sed "s|^FROM .*|FROM $BASE|" "$HERE/Modelfile" > "$TMP"
ollama create aurus -f "$TMP"
rm -f "$TMP"

echo; echo "Testing the model:"
ollama run aurus "In one sentence, what should I do if my debit card is stolen?"
echo; echo "Done. The backend picks up the 'aurus' model automatically (OLLAMA_MODEL=aurus)."
