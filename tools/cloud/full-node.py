# A list of contract addresses (base58, one a line: tools/keep-site.sh <site> list).
#   full-node.py there <http web root> <list>   every piece asked for once on that node: how many it serves
#   full-node.py hex <list>                     the same list as tools/node-io's `hold` reads it
import sys, urllib.request as u
from concurrent.futures import ThreadPoolExecutor
A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
ids = [l.strip() for l in open(sys.argv[-1]) if l.strip()]
if sys.argv[1] == "hex":
    for i in ids:
        n = 0
        for c in i: n = n * 58 + A.index(c)
        print(n.to_bytes(32, "big").hex())
    sys.exit()
ids = ids[2:]   # (the two sites first: they have no file `piece`)
def there(a):
    try: return bool(u.urlopen(f"{sys.argv[2]}/{a}/piece", timeout=30).read())
    except Exception: return False
with ThreadPoolExecutor(8) as x: ok = sum(x.map(there, ids))
print(f"a minute later: {ok} of {len(ids)} pieces served")
