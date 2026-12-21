"""documents.py - writes the documents of the data contract into the data folder.

Each document starts with contract_version, document and generated_at, is written to a temporary file then renamed
(a reader never sees half a document), and is listed in the `meta` document, written last.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

from .. import CONTRACT_VERSION
from ..anomalies import AnomalyLog

FACEPLATE_FILE = re.compile(r'^\d+\.json$')


class Writer:
    def __init__(self, folder: str, now: int, log: AnomalyLog):
        self.folder = folder
        self.now = now
        self.log = log
        self.written: list[dict[str, Any]] = []

    def document(self, name: str, body: dict[str, Any]) -> dict[str, Any]:
        return dict(contract_version=CONTRACT_VERSION, document=name, generated_at=self.now, **body)

    def write(self, name: str, path: str, body: dict[str, Any]) -> bool:
        target = os.path.join(self.folder, path)
        tmp = os.path.join(os.path.dirname(target), '.' + os.path.basename(target) + '.tmp')
        try:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(tmp, 'w', encoding='utf-8') as f:
                # dumps, not dump: the whole text at once is written by the C encoder, several times faster
                f.write(json.dumps(self.document(name, body), ensure_ascii=False, separators=(',', ':')))
            os.replace(tmp, target)
        except OSError as err:
            self.log.error('output.unwritable', f'{path}: {err.strerror}', source='outputs', subject=path)
            return False
        self.written.append(dict(document=name, path=path, generated_at=self.now))
        return True

    def remove_stale_faceplates(self, kept: set[str]) -> None:
        """Faceplates of switches no longer followed (removed from LibreNMS, disabled) are deleted."""
        folder = os.path.join(self.folder, 'devices')
        try:
            names = os.listdir(folder)
        except FileNotFoundError:
            return
        for n in names:
            if FACEPLATE_FILE.match(n) and n not in kept:
                try:
                    os.remove(os.path.join(folder, n))
                except OSError as err:
                    self.log.warning('output.unremovable', f'devices/{n}: {err.strerror}', source='outputs', subject=n)
