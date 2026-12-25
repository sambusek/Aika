# Aggiunge un nome alla riga «const { … } = _D;» di ogni blocco di primo livello che lo usa come funzione (es. close).
# Uso: python3 tools/aggiungi-dipendenza.py src/ui/modulo.js close
import re, sys
p, name = sys.argv[1], sys.argv[2]
L = open(p).read().split('\n')
starts = [i for i, l in enumerate(L) if l and l[0] not in ' })]' and not l.startswith('//')] + [len(L)]
out, n = L[:starts[0]], 0
for a, b in zip(starts, starts[1:]):
    ch = L[a:b]
    if any(re.search(r"(^|[^\w.$])%s\(" % name, l) for l in ch):
        for j, l in enumerate(ch):
            m = re.match(r"(\s*)const \{ (.*) \} = _D;$", l)
            if m:
                names = sorted(set(m.group(2).split(', ')) | {name}, key=str.lower)
                ch[j] = f"{m.group(1)}const {{ {', '.join(names)} }} = _D;"
                break
        else:
            for j, l in enumerate(ch):
                if l.rstrip().endswith('{'):
                    ind = re.match(r"\s*", ch[j + 1]).group(0) or '  '
                    ch.insert(j + 1, f"{ind}const {{ {name} }} = _D;")
                    break
        n += 1
    out += ch
open(p, 'w').write('\n'.join(out))
print(n, 'blocchi')
