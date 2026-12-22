import re,sys,subprocess
f=sys.argv[1]
out=subprocess.run(['npx','eslint','--rule','no-unused-vars:error','-f','unix',f],capture_output=True,text=True,cwd='/home/claude/aika').stdout
un=set(re.findall(r"'([^']+)' is defined but never used",out))
s=open(f).read()
def fix(m):
    names=[n.strip() for n in m.group(1).replace('\n',' ').split(',') if n.strip()]
    keep=[n for n in names if n not in un]
    return 'import { '+', '.join(keep)+' } from '+m.group(2) if keep else ''
s=re.sub(r"import \{([^}]*)\} from ('\.\./util\.js';|'\./state\.js';)",fix,s)
open(f,'w').write(s)
print('tolti:',sorted(un))
