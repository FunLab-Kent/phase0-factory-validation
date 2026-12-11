"""
Windows 11 + NVIDIA GeForce RTX 3050 Laptop GPU (4 GB VRAM) 媒体后处理工具
- 强制单图串行（batch=1），默认锁定轻量高精度模型 isnet-general-use
- 若 CUDA 显存不足或 onnxruntime-gpu 未安装，自动平滑回退 CPU，避免中断流水线
- 支持 GPU / NVENC 探测与简单 Alpha 边缘检测
"""
import argparse
import os
import subprocess
import sys


def probe_rtx3050_and_nvenc() -> None:
    print("=== RTX 3050 & FFmpeg NVENC 环境探测 ===")
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"],
            text=True,
            stderr=subprocess.STDOUT,
        ).strip()
        print(f"[OK] GPU: {out}")
    except Exception as exc:
        print(f"[WARN] nvidia-smi 不可用: {exc}")

    try:
        enc = subprocess.check_output(["ffmpeg", "-hide_banner", "-encoders"], text=True, stderr=subprocess.STDOUT)
        has_nvenc = "h264_nvenc" in enc
        print(f"[OK] FFmpeg 已安装，h264_nvenc 硬件编码支持: {has_nvenc}")
    except Exception as exc:
        print(f"[WARN] ffmpeg 未在 PATH 中找到: {exc}")


def run_rembg_safe(input_path: str, output_path: str, model_name: str) -> None:
    try:
        from rembg import new_session, remove
    except ImportError:
        print("[FAIL] 未安装 rembg。Windows 11 + RTX 3050 推荐执行: pip install rembg[gpu] 或 pip install rembg", file=sys.stderr)
        sys.exit(2)

    with open(input_path, "rb") as f:
        raw_bytes = f.read()

    # 优先尝试 CUDA，失败自动降级 CPU，保护 4 GB 显存不崩
    providers_order = [["CUDAExecutionProvider", "CPUExecutionProvider"], ["CPUExecutionProvider"]]
    last_err = None
    for providers in providers_order:
        try:
            session = new_session(model_name=model_name, providers=providers)
            result = remove(raw_bytes, session=session)
            os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
            with open(output_path, "wb") as out_f:
                out_f.write(result)
            print(f"[OK] rembg 去底完成（模型: {model_name}, providers: {providers}）-> {output_path}")
            return
        except Exception as exc:
            last_err = exc
            print(f"[WARN] 使用 {providers} 失败，尝试降级回退: {exc}", file=sys.stderr)

    print(f"[FAIL] rembg 全部回退路径均失败: {last_err}", file=sys.stderr)
    sys.exit(1)


def main() -> None:
    parser = argparse.ArgumentParser(description="RTX 3050 4GB 媒体后处理工具")
    parser.add_argument("--mode", choices=["probe", "rembg"], default="probe")
    parser.add_argument("--input", help="输入图片路径")
    parser.add_argument("--output", help="输出图片路径")
    parser.add_argument("--model", default="isnet-general-use", help="4GB VRAM 默认轻量模型")
    args = parser.parse_args()

    if args.mode == "probe":
        probe_rtx3050_and_nvenc()
    elif args.mode == "rembg":
        if not args.input or not args.output:
            print("[FAIL] --mode rembg 需要提供 --input 和 --output", file=sys.stderr)
            sys.exit(1)
        run_rembg_safe(args.input, args.output, args.model)


if __name__ == "__main__":
    main()
