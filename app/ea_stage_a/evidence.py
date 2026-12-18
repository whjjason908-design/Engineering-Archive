"""Motion Lab 13: resolve a query once and keep per-term, per-file evidence.

Only fields already read from the archive and its content index are used here.
No file is opened while ranking a result or explaining a term.
"""
from collections import defaultdict
import os

from .catalog import EXTENSIONS, file_suffix
from .search import match_position, query_terms


# Bare format names are strict. A dot requests a single actual extension.
# Quoting one vocabulary word explicitly searches for its text instead.
_GROUPS = {
    'excel': ('xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'xltm'),
    'ppt': ('ppt', 'pptx'),
    'word': ('doc', 'docx'),
    '圖片': ('png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif', 'heic'),
}
_ALIASES = {'powerpoint':'ppt', '簡報':'ppt', '简报':'ppt', 'image':'圖片', '图片':'圖片',
            '圖檔':'圖片', '图档':'圖片'}
_SINGLE = {k[1:] for k in EXTENSIONS} | {s for group in _GROUPS.values() for s in group}
_SINGLE.update(('pptm', 'docm', 'pps', 'ppsx', 'svg'))
_QUOTES = {'"':'"', "'":"'", '「':'」', '『':'』', '“':'”', '‘':'’'}


def formats(term):
    word = _ALIASES.get(term, term)
    if word in _GROUPS:
        return _GROUPS[word]
    key = word.removeprefix('.')
    return (key,) if key in _SINGLE else ()


def literal(term):
    if len(term) >= 3 and _QUOTES.get(term[0]) == term[-1]:
        return term[1:-1]
    return term


class Query:
    def __init__(self, query):
        self.terms = query_terms(query)
        self.formats = {t:formats(t) for t in self.terms if formats(t)}
        self.words = list(dict.fromkeys(literal(t) for t in self.terms if t not in self.formats))
        self.steps = [(t, self.formats.get(t), literal(t)) for t in self.terms]

    def __bool__(self):
        return bool(self.terms)

    def shortlist(self, con, maximum):
        """A format is a necessary condition independent of the index.

        The smallest group is a conservative seed. Folders with a dotted
        name are rejected in the regular pass. Bound the SQL parameter list.
        """
        if not self.formats:
            return None
        allowed = min(self.formats.values(), key=len)
        ids = set()
        for card_id, name in con.execute('SELECT card_id,name FROM attachments'):
            if file_suffix(name)[1:] in allowed:
                ids.add(card_id)
                if len(ids) > maximum:
                    return None
        return tuple(ids)

    def explain(self, card, indexed):
        attachments = card['attachments']
        if self.formats and not attachments:
            return False
        ext = {a['id']:file_suffix(a['name'])[1:] for a in attachments
               if not str(a.get('sha256', '')).startswith('folder:')} if self.formats else {}
        if self.formats and not all(any(s in allowed for s in ext.values()) for allowed in self.formats.values()):
            return False
        fields = [(k, card[k]) for k in ('title', 'summary', 'notes')]
        fields.extend(('tag', t['name'] + ' ' + t['group']) for t in card['tags'])
        fields.extend(('category', name) for name in card['categories'])
        strong, weak, per_file = set(), set(), defaultdict(set)
        direct = defaultdict(set)
        evidence = []
        file_names = {a['id']:a['name'] for a in attachments}
        for n, (word, allowed, needle) in enumerate(self.steps):
            sources = []
            if allowed:
                for aid, suffix in ext.items():
                    if suffix in allowed:
                        sources.append({'field':'format', 'att':aid, 'text':suffix.upper()})
                        direct[aid].add(n)
                        per_file[aid].add(n)
            else:
                for field, value in fields:
                    hit = _field(field, value, needle)
                    if hit:
                        if field == 'tag':
                            if hit['text'].endswith(' 自訂') and '自訂' not in needle:
                                hit['text'] = hit['text'][:-3]
                            hit['text'] = '#' + hit['text']
                        sources.append(hit)
                        (weak if field in ('summary', 'notes') else strong).add(n)
                hits = indexed.get(needle, {})
                for a in attachments:
                    aid = a['id']
                    file_hit = _field('filename', a['name'], needle)
                    if file_hit:
                        sources.append({**file_hit, 'att':aid})
                        direct[aid].add(n)
                        per_file[aid].add(n)
                    if hits.get(aid):
                        hit = hits[aid][0]
                        sources.append({'field':'content', 'att':aid, 'loc':hit['loc'],
                                        'text':hit['snippet'][:200], 'copy_sha':hit.get('copy_sha')})
                        direct[aid].add(n)
                        per_file[aid].add(n)
                    folder = _field('folder', os.path.dirname(a['path']), needle)
                    if folder:
                        sources.append({**folder, 'att':aid})
                        per_file[aid].add(n)
            if not sources:
                return False
            evidence.append({'word':word, 'hits':sources})
        # A single file may borrow shared metadata. A folder name belongs
        # only to its own attachment. Never combine two files to get tier 0.
        total = len(self.steps)
        common = strong | weak
        eligible = []
        for aid, own in per_file.items():
            if len(own | common) != total:
                continue
            rank = 0 if len(direct[aid]) == total else 1 if len(own | strong) == total else 2
            eligible.append((rank, -len(direct[aid]), aid))
        eligible.sort(key=lambda row:row[:2])
        if eligible:
            tier = eligible[0][0]
        elif len(common) == total:
            tier = 1 if len(strong) == total else 2
        else:
            tier = 3
        best = [aid for level, _, aid in eligible if level == tier]
        # Keep the wall payload small. A source carries the attachment ID,
        # and the card already contains its path and full file name.
        card['proof'] = {'tier':tier, 'best':best, 'terms':evidence}
        matches = []
        for step in evidence:
            for source in step['hits']:
                if source['field']=='content':
                    matches.append({**source, 'name':file_names[source['att']]})
        matches.sort(key=lambda m:m['att'] not in best)
        if len(matches)<3:
            matches.extend(hit for s in evidence for hit in s['hits'] if hit['field']!='content')
        card['matches'] = matches[:3]
        return True

    @staticmethod
    def together(card, grouped):
        proof = card['proof']
        aid = next((key for key in proof['best'] if key in grouped), None)
        if not aid:
            return
        item = grouped[aid]
        # Prefer the matching row/slide as a group, keeping the *actual*
        # cell/paragraph/notes location for each word shown in the popup.
        by_word = {h['term']:h for h in item.get('hits', ()) if h.get('term')}
        for step in proof['terms']:
            hit = by_word.get(literal(step['word']))
            if hit:
                for h in step['hits']:
                    if h.get('att')==aid and h['field']=='content':
                        h.update(loc=hit['loc'], text=hit['snippet'][:200], copy_sha=hit.get('copy_sha'))
        first = {'field':'content', 'att':aid,
                 'name':next(a['name'] for a in card['attachments'] if a['id']==aid),
                 'loc':item['loc'], 'text':item['snippet'][:260],
                 'copy_sha':item.get('copy_sha'), 'together':True}
        card['matches'] = [first, *card['matches'][:2]]


def _field(kind, value, term):
    if not value:
        return None
    position = match_position(value, term)
    if position is None:
        return None
    # Positions are in normalized text. Keep original strings intact where
    # possible and show context around a late match in a long personal note.
    if len(value) > 180:
        # Preserve case, units and the exact source spelling in the snippet.
        value = value.strip()
        start = min(max(0, len(value)-100), max(0, position - 45))
        end = start + max(145, len(term)+45)
        value = ('…' if start else '') + value[start:end] + ('…' if end<len(value) else '')
    return {'field':kind, 'text':value}
