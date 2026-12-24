import json
import requests

URL = 'https://translate.googleapis.com/translate_a/single'
HEADERS = {'User-Agent': 'Mozilla/5.0'}

for word in ['cedar', 'glade', 'looked', 'ringing', 'slowly', 'children', 'was', 'Anastasia']:
    r = requests.post(URL, params={'client': 'gtx', 'sl': 'en', 'tl': 'fa', 'dt': 'bd'}, data={'q': word}, headers=HEADERS, timeout=30)
    try:
        d = r.json()
    except Exception:
        print(word, r.status_code, r.text[:100])
        continue
    print('===', word, r.status_code, 'top-level len', len(d))
    print(json.dumps(d, ensure_ascii=False)[:900])

# test repeated q (single endpoint) for multiple words
r = requests.post('https://translate.googleapis.com/translate_a/t', params={'client': 'gtx', 'sl': 'en', 'tl': 'fa', 'dt': 'bd'}, data=[('q', 'cedar'), ('q', 'glade')], headers=HEADERS, timeout=30)
print('=== repeated q', r.status_code, r.text[:500])
