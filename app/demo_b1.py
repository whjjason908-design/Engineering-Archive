"""Isolated B1 demo with synthetic watched folders and a five-card archive."""
import argparse
from datetime import datetime
import json
from pathlib import Path

from demo import create_demo
from ea_stage_a.inbox import Inbox
from ea_stage_a.store import ArchiveError


def create_b1_demo(output):
    archive = create_demo(output)  # Never overwrites an existing output directory.
    root = Path(output) / 'watched_synthetic'
    (root / 'new_subfolder').mkdir(parents=True)
    (root / 'synthetic_notes.txt').write_text('ENTIRELY SYNTHETIC\nA fictional lab checklist awaiting tags.\n', encoding='utf-8')
    (root / 'new_subfolder' / 'synthetic_readings.csv').write_text('fictional_sample,value\nA,17\nB,21\n', encoding='utf-8')
    tick = [1000.0]
    inbox = Inbox(archive, clock=lambda: tick[0])
    inbox.add_root(root)
    inbox.scan(); tick[0] += 3
    result = inbox.scan()
    counts = archive.counts()
    if result['added'] != 2 or result['errors'] or counts != {'classified': 3, 'unclassified': 2, 'ignored': 0}:
        raise ArchiveError('demo_incomplete', json.dumps({
            'archive': str(archive.directory), 'watch_folder': str(root.absolute()),
            'scan': result, 'counts': counts,
        }, ensure_ascii=False, indent=2))
    (Path(output) / 'b1_acceptance.json').write_text(json.dumps({
        'synthetic_only': True, 'classified': 3, 'unclassified': 2,
        'watch_folder': str(root.absolute()), 'archive': str(archive.directory),
        'originals_copied': False, 'real_os_open_tested': False
    }, indent=2), encoding='utf-8')
    return archive


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output')
    args = parser.parse_args()
    output = args.output or str(Path.home() / 'EngineeringArchiveData' / ('B1-Demo-' + datetime.now().strftime('%Y%m%d-%H%M%S-%f')))
    try:
        archive = create_b1_demo(output)
    except (ArchiveError, OSError) as e:
        parser.exit(1, f'B1 demo could not finish. Details:\n{e}\n')
    print('B1 synthetic demo PASS: 3 classified + 2 unclassified cards.')
    print('Watch folder:', Path(output) / 'watched_synthetic')
