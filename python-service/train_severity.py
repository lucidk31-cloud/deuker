"""Train DEUKER Damage Severity & Relative Size Classifier (ConvNeXt-Tiny).

Predicts relative visual severity classes (klein, middelgroot, groot) — never physical mm/cm
without calibration targets.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, models, transforms


def train(data_dir: Path, epochs: int, batch_size: int, lr: float, out_path: Path) -> None:
    if not (data_dir / "train").exists():
        raise FileNotFoundError(f"Trainingsmap ontbreekt: {data_dir / 'train'}")

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    tf_train = transforms.Compose(
        [
            transforms.Resize((256, 256)),
            transforms.RandomHorizontalFlip(),
            transforms.ColorJitter(brightness=0.2, contrast=0.2),
            transforms.ToTensor(),
            transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
        ]
    )
    ds = datasets.ImageFolder(str(data_dir / "train"), transform=tf_train)
    loader = DataLoader(ds, batch_size=batch_size, shuffle=True, num_workers=2)

    model = models.convnext_tiny(weights=models.ConvNeXt_Tiny_Weights.DEFAULT)
    model.classifier[2] = nn.Linear(model.classifier[2].in_features, len(ds.classes))
    model.to(device)

    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-2)
    criterion = nn.CrossEntropyLoss()

    for epoch in range(epochs):
        model.train()
        total_loss = 0.0
        for imgs, targets in loader:
            imgs, targets = imgs.to(device), targets.to(device)
            opt.zero_grad()
            loss = criterion(model(imgs), targets)
            loss.backward()
            opt.step()
            total_loss += float(loss.item())
        print(f"epoch={epoch + 1}/{epochs} avg_loss={total_loss / max(1, len(loader)):.4f}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"state_dict": model.state_dict(), "classes": ds.classes}, out_path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--out", type=Path, default=Path("weights/deuker_severity.pt"))
    args = parser.parse_args()
    train(args.data, args.epochs, args.batch, args.lr, args.out)
