"""Run the unmodified Seed-VC entry point with MPS-compatible pitch arrays."""
import os
import runpy
import sys

sys.path.insert(0, os.getcwd())
import torch

if os.getenv("SING_DEVICE") == "cpu":
    torch.backends.mps.is_available = lambda: False
elif torch.backends.mps.is_available():
    from modules.rmvpe import RMVPE

    extract = RMVPE.infer_from_audio

    def pitch_float32(self, *args, **kwargs):
        # RMVPE may return float64. Metal cannot transfer that dtype to MPS.
        return extract(self, *args, **kwargs).astype("float32", copy=False)

    RMVPE.infer_from_audio = pitch_float32

runpy.run_path("inference.py", run_name="__main__")
