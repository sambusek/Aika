# Sposta una sezione di main.js in src/ui/<file>.js senza toccare la logica: export dei nomi usati altrove,
# dipendenze da main.js via init<Nome>(deps) e `const { … } = D;` in cima alle funzioni che le usano.
import re,sys,json,subprocess,collections
cfg=json.load(open(sys.argv[1]))
modfile=cfg['file']; init=cfg['init']; keep=set(cfg.get('keep',[])); header=cfg['header']; getters=set(cfg.get('getters',[]))
p='/home/claude/aika/src/main.js';L=open(p).read().split('\n')
st=next(i for i,l in enumerate(L) if l.startswith(cfg['start'])); en=next(i for i,l in enumerate(L) if i>st and l.startswith(cfg['end']))
sec=L[st:en]
# split section into top-level chunks (start at col-0 decl or comment), keep those in `keep` in main
chunks=[];cur=[]
for l in sec:
    if re.match(r'^(?:async )?(?:function|const|let) |^/[/*]',l) and cur and not re.match(r'^/[/*]',cur[-1] if cur else ''):
        chunks.append(cur);cur=[]
    cur.append(l)
chunks.append(cur)
def cname(c):
    for l in c:
        m=re.match(r'^(?:async )?(?:function|const|let) ([A-Za-z_$][\w$]*)',l)
        if m: return m.group(1)
    return None
stay=[];move=[];prev=False
for c in chunks:
    n=cname(c)
    k=(n in keep) if n else prev
    (stay if k else move).append(c); prev=k
movetxt='\n'.join(sum(move,[]))
names=[]
for l in movetxt.split('\n'):
    m=re.match(r'^(?:async )?(?:function|const|let) ([A-Za-z_$][\w$]*)',l)
    if m: names.append(m.group(1))
rest=L[:st]+sum(stay,[])+L[en:]
R='\n'.join(rest)
used_out=[n for n in names if re.search(r'(?<![\w$.\'"#-])'+re.escape(n)+r'(?![\w$\'"-])',R)]
# also names declared in multi-decl lines (e.g. `let a = 1,\n  b = 2;`) used outside: detect via lint later
UT="esc, low, hm, fday, fromKey, dkey, addDays, monday, fdur, H, pad, isoWeek, clock, PAL, dtf, at, idTime, dayIdx, uid, plDate, noacc, PLWD, ov"
ST="$, docs, vault, mode, ready, view, day, wk, ctx, who, VER, bump, setv, NOP, proj, list, status, sett, memo, ui, DF0, df, dview, dlimit, dIds, exId, dragEnd, edState, rpop, rDraft, tkDraft, prs, uts, rdMode, rdCur, pal, dExp, lsGet, lsSet, hapticOn, dFull, plumbOn, exGroup, sumLast, undoPrev"
body=movetxt
for n in used_out: body=re.sub(r'(?m)^(async function|function|const|let) '+re.escape(n)+r'\b',r'export \1 '+n,body,count=1)
mod=header+f"import {{ {UT} }} from '../util.js';\nimport {{ {ST} }} from './state.js';\n\nlet _D = {{}};\nexport function {init}(deps) {{\n  _D = deps;\n}}\n\n"+body+'\n'
open(modfile,'w').write(mod)
# lint for undefined
out=subprocess.run(['npx','eslint','--no-eslintrc','--env','browser,es2022','--parser-options','ecmaVersion:2022','--parser-options','sourceType:module','--rule','no-undef:error','-f','unix',modfile],capture_output=True,text=True,cwd='/home/claude/aika').stdout
und=[(int(m.group(1)),m.group(2)) for m in re.finditer(r":(\d+):\d+: '([^']+)' is not defined",out)]
ML=mod.split('\n')
tops=[i for i,l in enumerate(ML) if re.match(r'^(?:export )?(?:async )?(?:function|const|let) |^(?:document|window)\.addEventListener\(',l)]
need=collections.defaultdict(set);alld=set()
for ln,n in und:
    o=max([i for i in tops if i<=ln-1],default=None)
    need[o].add(n);alld.add(n)
bad=[]
for o in sorted([k for k in need if k is not None],reverse=True):
    if not ML[o].rstrip().endswith('{'): bad.append(ML[o]);continue
    ML.insert(o+1,'  const { '+', '.join(sorted(need[o]))+' } = _D;')
if None in need or bad: print('DA SISTEMARE A MANO:',need.get(None),bad)
open(modfile,'w').write('\n'.join(ML))
# main: remove moved code, import exports, init deps
imp=f"import {{ {init}, {', '.join(used_out)} }} from './ui/{modfile.split('/')[-1]}';"
R=R.replace("import { DROPBOX_APP_KEY,",imp+"\nimport { DROPBOX_APP_KEY,",1)
# le variabili riassegnabili di main.js (let, anche nelle dichiarazioni multiple) passano come getter
lets=set()
for mm in re.finditer(r'(?m)^let ([\s\S]*?);\n',R):
    body=mm.group(1);depth=0
    lets.add(re.match(r'\s*([A-Za-z_$][\w$]*)',body).group(1))
    for k,ch in enumerate(body):
        if ch in '([{': depth+=1
        elif ch in ')]}': depth-=1
        elif ch==',' and depth==0:
            m2=re.match(r'\s*([A-Za-z_$][\w$]*)\s*(=|,|$)',body[k+1:])
            if m2: lets.add(m2.group(1))
getters|=lets
dl=', '.join((f'get {d}() {{ return {d}; }}' if d in getters else d) for d in sorted(alld))
R=R.replace("initImpostazioni({",f"// dipendenze della vista {cfg['label']}\n{init}({{ {dl} }});\ninitImpostazioni({{",1)
open(p,'w').write(R)
print('spostate',len(movetxt.split('\n')),'righe; export:',used_out); print('dipendenze:',sorted(alld))
