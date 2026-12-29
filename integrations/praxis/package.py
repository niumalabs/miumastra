"""Build the two local Kaiwu import packages from the same skill."""
import base64
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parent
dest = Path(sys.argv[1])
dest.mkdir(parents=True, exist_ok=True)
plugin = '.workdsh-expert/plugin.json'
agent = 'agents/niuma-presales.md'
skill = 'skills/niuma-workbench/SKILL.md'
documents = {key: (root / key).read_text() for key in [plugin, agent, skill]}
meta = json.loads(documents[plugin])
avatar = 'avatars/compass.png'
image = (root / avatar).read_bytes()
encoded = base64.b64encode(image).decode('ascii')
parts = re.split(r'<!-- kaiwu:(\w+) -->\n## [^\n]+\n', documents[agent])
sections = dict(zip(parts[1::2], (v.strip() for v in parts[2::2])))
assert set(sections) == {'role', 'methodology', 'boundaries', 'deliverables'}
assert 'key: niuma\n    required: true' in parts[0] and 'skillId: niuma-workbench' in parts[0]
definition = dict(packageDocuments=documents, packageAssets={avatar: {'base64': encoded}},
                  name=meta['displayName']['zh'], description=meta['displayDescription']['zh'],
                  avatarRef='data:image/png;base64,' + encoded, **sections, tags=meta['tags'],
                  categoryId=meta['categoryId'],
                  examples=[{'id': f'prompt-{i}', 'prompt': s} for i, s in enumerate(meta['quickPrompts'], 1)],
                  skillRequirements=[{'name': 'niuma-workbench', 'skillId': 'niuma-workbench'}],
                  futureRequirements=[{'kind': 'connector', 'key': 'niuma', 'required': True,
                                       'description': parts[0].split('    description: ')[1].splitlines()[0]}])


def as_bytes(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + '\n').encode()


def archive(name, entries):
    path = dest / name
    with zipfile.ZipFile(path, 'w') as z:
        for key, value in entries.items():
            z.writestr(zipfile.ZipInfo(key), value, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None and all(z.read(k) == v for k, v in entries.items())
    print(hashlib.sha256(path.read_bytes()).hexdigest(), path)


version = meta['version']
payload = {'expert.json': as_bytes({'definition': definition, 'sourceAttribution': '牛马罗盘 · 售前工作方案 ' + version}),
           **{k: v.encode() for k, v in documents.items()}, avatar: image}
manifest = {'format': 'workdsh-expert', 'schemaVersion': 1, 'expertFile': 'expert.json',
            'files': [{'path': k, 'size': len(v), 'sha256': hashlib.sha256(v).hexdigest()} for k, v in payload.items()]}
archive(f'罗盘售前助理-直连版-{version}.expert.zip', {'manifest.json': as_bytes(manifest), **payload})
archive(f'牛马罗盘技能-{version}.zip', {'niuma-workbench/SKILL.md': payload[skill]})
