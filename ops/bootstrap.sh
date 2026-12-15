#!/usr/bin/env bash
# Sets up the Python and Node tooling Sofey work needs on a plain Linux box.
#
# Needs no GPU. Expect a few minutes on a fresh machine, most of it spent
# downloading wheels (weasyprint, cairosvg and rapidocr-onnxruntime are the big
# ones). Safe to run again: anything already installed is skipped, not reinstalled.
#
# Usage:  bash ops/bootstrap.sh
#
# System libraries are not installed here: weasyprint needs libpango and
# cairosvg needs libcairo at runtime. On Debian/Ubuntu:
#   apt-get install -y libpango-1.0-0 libcairo2
# If pip refuses with "externally-managed-environment", use a venv and rerun:
#   python3 -m venv .venv && . .venv/bin/activate && bash ops/bootstrap.sh

set -euo pipefail

PYTHON="${PYTHON:-python3}"

# --- preflight: python3 and pip must exist --------------------------------
if ! command -v "$PYTHON" >/dev/null 2>&1; then
  echo "ERROR: $PYTHON is not on PATH. Install Python 3 first." >&2
  exit 1
fi
echo "python: $("$PYTHON" --version 2>&1) ($(command -v "$PYTHON"))"

if "$PYTHON" -m pip --version >/dev/null 2>&1; then
  PIP=("$PYTHON" -m pip)
elif command -v pip3 >/dev/null 2>&1; then
  PIP=(pip3)
elif command -v pip >/dev/null 2>&1; then
  PIP=(pip)
else
  echo "ERROR: pip is not installed. On Debian/Ubuntu: apt-get install -y python3-pip" >&2
  exit 1
fi
echo "pip: $("${PIP[@]}" --version)"

# --- Python packages ------------------------------------------------------
# One package per line. These are distribution names, not import names:
# python-docx imports as docx, pillow as PIL, pymupdf as fitz.
PACKAGES=(
  pymupdf
  pdfplumber
  pypdf
  kreuzberg
  weasyprint
  reportlab
  python-docx
  openpyxl
  xlsxwriter
  python-pptx
  rapidocr-onnxruntime
  faster-whisper
  sherpa-onnx
  cairosvg
  polars
  matplotlib
  pillow
)

missing=()
for pkg in "${PACKAGES[@]}"; do
  if "${PIP[@]}" show "$pkg" >/dev/null 2>&1; then
    echo "skip  $pkg (already installed)"
  else
    echo "need  $pkg"
    missing+=("$pkg")
  fi
done

if [ "${#missing[@]}" -eq 0 ]; then
  echo "python packages: nothing to do"
else
  echo "installing ${#missing[@]} package(s)"
  "${PIP[@]}" install --upgrade "${missing[@]}"
fi

# --- Node -----------------------------------------------------------------
# The app is built with Node 22 in CI (see .github/workflows/android.yml).
if command -v node >/dev/null 2>&1; then
  echo "skip  node $(node --version) (already installed)"
else
  echo "need  node 22 - install it from https://nodejs.org or your distro, then rerun"
fi
if command -v npm >/dev/null 2>&1; then
  echo "skip  npm $(npm --version) (already installed)"
else
  echo "need  npm - it ships with node"
fi

# Global npm tools, one package per line. Empty for now: add a name here when we
# agree on one, so every box gets the same tool.
NPM_PACKAGES=()
if [ "${#NPM_PACKAGES[@]}" -gt 0 ]; then
  for pkg in "${NPM_PACKAGES[@]}"; do
    if npm ls -g --depth=0 "$pkg" >/dev/null 2>&1; then
      echo "skip  $pkg (already installed)"
    else
      echo "need  $pkg"
      npm install -g "$pkg"
    fi
  done
else
  echo "npm tools: none listed yet"
fi

# --- confirm every package is visible to pip ------------------------------
for pkg in "${PACKAGES[@]}"; do
  if ! "${PIP[@]}" show "$pkg" >/dev/null 2>&1; then
    echo "ERROR: $pkg is still missing after install" >&2
    exit 1
  fi
done
echo "bootstrap complete"
