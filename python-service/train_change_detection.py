"""Train DEUKER Siamese Reference-vs-Return Change Detector.

Takes aligned (before_crop, after_crop) pairs per vehicle part to classify:
NO_VISIBLE_CHANGE, KNOWN_DAMAGE, NEW_DAMAGE, POSSIBLY_WORSENED, UNEXPECTED_VISUAL_CHANGE.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import torch
import torch.nn as nn
from torchvision import models


class SiameseChangeNet(nn.Module):
    def __init__(self, num_classes: int = 5) -> None:
        super().__init__()
        backbone = models.resnet34(weights=models.ResNet34_Weights.DEFAULT)
        feat_dim = backbone.fc.in_features
        backbone.fc = nn.Identity()
        self.encoder = backbone
        self.head = nn.Sequential(
            nn.Linear(feat_dim * 3, 256),
            nn.ReLU(inplace=True),
            nn.Dropout(0.25),
            nn.Linear(256, num_classes),
        )

    def forward(self, before: torch.Tensor, after: torch.Tensor) -> torch.Tensor:
        fb = self.encoder(before)
        fa = self.encoder(after)
        diff = torch.abs(fa - fb)
        return self.head(torch.cat([fb, fa, diff], dim=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Verify or initialize DEUKER Siamese ChangeNet.")
    parser.add_argument("--out", type=Path, default=Path("weights/deuker_change_init.pt"))
    args = parser.parse_args()
    net = SiameseChangeNet()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"arch": "SiameseChangeNet-ResNet34", "trained": False, "state_dict": net.state_dict()}, args.out)
    print(f"Initialized untrained SiameseChangeNet checkpoint at {args.out}")
