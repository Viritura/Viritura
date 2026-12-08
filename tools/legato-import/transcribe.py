"""Local-only experimental PDF -> Legato 2 -> MusicXML -> Viritura MNX."""

import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

CODE_REVISION = "052c3b9701188d7bc1f3f3295294372796b8a418"
MODEL_REVISION = "b45b36b9ed254c62b771da5d0bfd463f8fa87113"


def decode_abc(tokenizer, tokens):
    # Byte-fallback tokens are marked special too. Dropping all special tokens
    # loses letters such as J and non-ASCII text in the released tokenizer.
    text = tokenizer.decode(tokens, skip_special_tokens=False)
    controls = set(tokenizer.all_special_tokens) | {"<|image|>", "<|unkown|>"}
    for token in controls:
        if not re.fullmatch(r"<0x[0-9A-Fa-f]{2}>", token):
            text = text.replace(token, "")
    return text


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True, help="New directory; never overwritten")
    parser.add_argument("--device", default="cuda:0")
    args = parser.parse_args()
    pdf = args.pdf.resolve(strict=True)
    if pdf.suffix.lower() != ".pdf":
        parser.error("Input must be a PDF")
    upstream = args.upstream.resolve(strict=True)
    revision = subprocess.check_output(
        ["git", "-C", str(upstream), "rev-parse", "HEAD"], text=True
    ).strip()
    if revision != CODE_REVISION:
        parser.error(f"Expected upstream revision {CODE_REVISION}, got {revision}")
    changes = subprocess.check_output(
        ["git", "-C", str(upstream), "status", "--porcelain"], text=True
    )
    if changes.strip():
        parser.error("Upstream checkout must be clean for reproducible inference")

    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    os.environ.setdefault("YOLO_CONFIG_DIR", str(output))
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    sys.path.insert(0, str(upstream))
    import torch
    import fitz
    from PIL import Image
    from huggingface_hub import snapshot_download
    from transformers import GenerationConfig
    from legato.pipeline import Legato2, render_pdf_as_vertical_image
    from utils.merge_abc import merge_abc_by_voice
    from utils.convert import cleanup_abc

    started = time.monotonic()
    with fitz.open(pdf) as source:
        pages = len(source)
    manifest = {
        "input": str(pdf),
        "inputSha256": hashlib.sha256(pdf.read_bytes()).hexdigest(),
        "pages": pages,
        "codeRevision": revision,
        "modelRevision": MODEL_REVISION,
        "device": args.device,
        "settings": {"dpi": 200, "beamSize": 1, "repetitionPenalty": 1.1, "maxLength": 2048, "yoloConf": 0.7},
        "versions": {
            package: importlib.metadata.version(package)
            for package in ["torch", "torchvision", "transformers", "ultralytics", "PyMuPDF"]
        },
        "decoder": "byte-safe, as in HF Space; not released skip_special_tokens=True",
        "merge": "strict all-system merge; never discard terminal systems on failure",
        "musicxmlNormalization": "upstream cleanup_abc + abc2xml; no MuseScore normalization or OMR-NED claim",
        "status": "started",
    }
    write_json(output / "manifest.json", manifest)
    if args.device.startswith("cuda"):
        if not torch.cuda.is_available():
            raise RuntimeError("GPU requested but unavailable; use --device cpu explicitly")
        manifest["gpu"] = torch.cuda.get_device_name(0)
    model_path = snapshot_download("guang-yang/legato-2", revision=MODEL_REVISION)
    omr = Legato2.from_pretrained(model_path, device=args.device)
    omr.model.eval()
    manifest["loadSeconds"] = time.monotonic() - started
    page = render_pdf_as_vertical_image(str(pdf), str(output / "rendered"), dpi=200)
    crops = omr.segment(page, str(output / "systems"))
    if not crops:
        raise RuntimeError("No systems detected; no score was imported")

    predicted = []
    records = []
    generation = GenerationConfig(max_length=2048, num_beams=1, repetition_penalty=1.1)
    for index, crop in enumerate(crops, 1):
        system_started = time.monotonic()
        with Image.open(crop) as image:
            inputs = omr.processor(
                images=[image], prefixes=["".join(predicted)], return_tensors="pt",
                padding=True, truncation=True,
            )
        inputs.pop("token_type_ids", None)
        inputs = {key: value.to(args.device) for key, value in inputs.items()}
        with torch.inference_mode():
            tokens = omr.model.generate(
                **inputs, generation_config=generation, use_model_defaults=False,
            )[0][len(inputs["input_ids"][0]):]
        text = decode_abc(omr.processor.tokenizer, tokens)
        predicted.append(text)
        records.append({
            "system": index, "crop": crop, "abc": text,
            "seconds": time.monotonic() - system_started,
            "generatedTokens": len(tokens),
        })
        write_json(output / "systems.json", records)
        if omr.processor.tokenizer.eos_token_id not in tokens.tolist():
            raise RuntimeError(f"System {index} did not reach EOS; refusing a truncated import")
        print(f"Transcribed system {index}/{len(crops)}", flush=True)

    raw_abc = merge_abc_by_voice(predicted.copy())
    (output / "score.raw.abc").write_text(raw_abc, encoding="utf-8")
    abc = cleanup_abc(raw_abc)
    if not abc.strip():
        raise RuntimeError("ABC cleanup produced an empty transcription")
    (output / "score.abc").write_text(abc, encoding="utf-8")
    converted = subprocess.run(
        [sys.executable, "-W", "ignore::DeprecationWarning", str(upstream / "utils/abc2xml.py"), "-"],
        input=abc, text=True, capture_output=True, check=True,
    )
    (output / "abc2xml.log").write_text(converted.stderr, encoding="utf-8")
    root = ET.fromstring(converted.stdout)
    if root.tag != "score-partwise" or not root.findall(".//note"):
        raise RuntimeError("ABC conversion did not produce nonempty partwise MusicXML")
    xml_path = output / "score.musicxml"
    xml_path.write_text(converted.stdout, encoding="utf-8")
    manifest["transcriptionSeconds"] = time.monotonic() - started - manifest["loadSeconds"]
    tool = Path(__file__).with_name("index.ts")
    imported = subprocess.run(
        ["pnpm", "exec", "tsx", str(tool), str(xml_path),
         str(output / "score.mnx"), str(output / "import-report.json")],
        cwd=tool.parents[2], text=True, capture_output=True,
    )
    (output / "import.log").write_text(imported.stdout + imported.stderr, encoding="utf-8")
    imported.check_returncode()
    manifest.update(status="imported-unreviewed", systems=len(crops), totalSeconds=time.monotonic() - started)
    write_json(output / "manifest.json", manifest)
    print(f"Imported unreviewed score: {output / 'score.mnx'}", flush=True)


if __name__ == "__main__":
    main()
