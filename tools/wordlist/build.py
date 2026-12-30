"""Build ZIKU's shared word-level catalog. Run from repository root, see README.md."""
from collections import Counter, defaultdict
from functools import lru_cache
import json, re, sys
from pathlib import Path

BASE = Path(__file__).parent
INPUT = Path(sys.argv[1])
def lines(name, encoding="utf-8"):
    return Path(name).read_text(encoding=encoding).splitlines()
def read_json(name):
    return json.loads(Path(name).read_text(encoding="utf-8"))

# Hierarchy, whole-word decisions, and hints from English sense labels
groups, domains, topics = [], [], []
tags, clues, parent, index = defaultdict(list), defaultdict(set), {}, {}
for line in lines(BASE / "topics.txt"):
    if not line.strip(): continue
    if line.startswith("."):
        groups.append(line[1:].split("|"))
    elif line.startswith("#"):
        code, labels = line[1:].split(" ", 1)
        domains.append([code, len(groups) - 1, *labels.split("|")])
    else:
        pair, en, keys, hints = line.split("|")
        tag, zh = pair.split(" ", 1)
        assert tag not in parent, tag
        parent[tag] = code
        index[tag] = len(topics)
        topics.append([tag, len(domains) - 1, zh, en])
        for w in keys.split():
            if tag not in tags[w]: tags[w].append(tag)
        for clue in hints.split(): clues[clue.replace("_", " ")].add(tag)
# Restrict the featured subjects to explicitly reviewed vocabulary.
for hint in list(clues):
    clues[hint] = {key for key in clues[hint] if parent[key] not in
                   ('politics','news','gaming','weather','fashion')}
for line in lines(BASE / 'review.txt'):
    if not line or line.startswith('#'): continue
    L, words = line.split(' ', 1)
    for w in words.split():
        tags[w] = L.split(',')
        assert all(t in parent for t in tags[w]), L

hsk = {w: int(k) for k, ws in read_json("hsk9.json").items() for w in ws}
baseline = set().union(*read_json("hsk.json").values())
supp = {}
D = defaultdict(list)
for l in lines('cedict.tsv'):
    if l:
        w, tr, p, gloss = l.split('\t')
        D[w].append((tr, p, gloss))
for l in lines(BASE / 'supplement.txt'):
    full, g = l.split('|')
    w, tr, p = full.split(' ', 2)
    assert w not in D and len(w) == len(tr) == len(p.split()), l
    supp[w] = [tr, p, g]
    D[w].append(supp[w])
assert not (set(hsk) | baseline | set(tags)) - set(D), (set(hsk) | baseline | set(tags)) - set(D)
pos = {s[0]:s[-1] for s in (l.split() for l in lines(INPUT/'pos.tsv'))}
sub = {x[0]: int(x[1]) for x in (l.split('\t') for l in lines(INPUT/'subtlex.tsv','gb18030')[3:])}
seg = {x[0]: int(x[1]) for x in (l.split('\t') for l in lines("seg.tsv")) if len(x)==2}

# Align the two word-frequency sources by dictionary headword. The third column
# of seg.tsv is an alias of a simplified entry, never a second headword.
def eligible(w):
    if w in tags or w in hsk or w in baseline: return True
    if len(w)==1 and (sub.get(w,0)<20 or pos.get(w,'').endswith('g') or pos.get(w,'') in ('nr','nrfg','nrt','x','nz')): return False
    if not re.fullmatch('[㐀-鿿〇]+',w): return False
    for tr, p, g in D[w]:
        if re.match(r'(?i)(?:surname |(?:old |archaic |erroneous |Japanese )*variant of |used in |see |\(bound form\)|\(archaic\)|\(old\))',g): continue
        if p[0].isupper() and (len(w) == 1 or pos.get(w,'').startswith('nr') or re.search(r'\(\d{3,4}|\(name\)|given name|personal name|surname |transcription of',g)): continue
        return True
    return False

valid = {w for w in D if eligible(w)}
def norm(w):
    return .60 * sub.get(w,0) / 33546516 + .40 * seg.get(w,0) / summed
summed = sum(seg.values())
def ranked(counts):
    return sorted(valid & counts.keys(), key=lambda w: (-counts[w], -norm(w), w))
spoken, written = ranked(sub), ranked(seg)
both = sorted(valid & (sub.keys() | seg.keys()), key=lambda w:(-norm(w),w))
head = set(both[:25000]) | set(spoken[:20000]) | set(written[:20000])
assert sum(len(w)>1 for w in both[:25000]) >= 20000
keys = head | set(hsk) | baseline | set(tags) | set(supp)
assert keys <= valid
all_words = sorted(keys, key=lambda w: (w not in head, -norm(w),w))

# WordNet 3.0 categories and hypernyms. The COW link adds Chinese lemmas.
wn, wn_en, cow = {}, defaultdict(list), defaultdict(list)
for fname in ['data.noun','data.verb','data.adj']:
    for line in lines(INPUT/fname):
        if not line or not line[0].isdigit(): continue
        a = line.partition('|')[0].split()
        end = 4 + int(a[3],16)*2
        sid = a[0] + '-' + a[2].replace('s','a')
        en = [word.replace('_',' ').lower() for word in a[4:end:2]]
        hyper = [a[i+1] + '-' + a[i+2] for i in range(end+1,end+1+int(a[end])*4,4) if a[i].startswith('@')]
        wn[sid] = (int(a[1]), en, hyper)
        for lemma in en: wn_en[lemma].append(sid)
for l in lines(INPUT/'cow.tsv')[1:]:
    k,_,w = l.split('\t')
    if w in keys and k in wn: cow[w].append(k)

# Specific senses override broad classifier defaults.
fallback = {0:'quality',1:'quality',2:'adv',3:'idea',4:'do',5:'wild',6:'material',7:'quality',8:'anatomy',9:'thought',
    10:'speaking',11:'idea',12:'worry',13:'dining',14:'community',15:'direction',16:'choose',17:'terrain',18:'identity',
    19:'earth',20:'green',21:'money',22:'change',23:'count',24:'cause',25:'appearance',26:'state',27:'material',28:'duration',
    29:'motions',30:'change',31:'thought',32:'speaking',33:'conflict',34:'dining',35:'manipulate',36:'do',
    37:'worry',38:'travelmove',39:'senses',40:'exchange',41:'do',42:'state',43:'temp',44:'quality'}
common = set("a the an or of in of to at for up be by on as is do so it i he she we they you way something one no have there with after before from your and his its any like sb sth some make out other into over time take than that all first one's form kind about used which also someone use act person thing type such on".split())
general = {'idea','state','quality','do','thought','adv','speaking','identity','travelmove','method','change'}
strict = {'genres','gameops','esports','items','play','policy','verify','ai','gov','news','elections','broadcast','editor','report','style','forecast','fabric','temp','storm','rain','shoes','clothes','beauty','posts','stream','slang'}
@lru_cache(None)
def related(sid, depth=0):
    if sid not in wn: return {}
    lex, syn, hyp = wn[sid]
    out = {fallback[lex]: (1.4 if lex in (5,8,13,20,28,39,43) else .72)}
    for e in syn[:2]:
        if depth and (e in ('organism','soul','causal agent','living thing','part','whole','point','plant','component','physical entity','attribute','measure','entity','substance','body','unit','amount','matter','change','activity','speech','object','sound','sign','event','phenomenon','place','group','article','geographic area','process','built-in','position','quality','condition','state','system','shape','property','location','instrumentality','device','division','means','name','information','statement','abstraction','communication','social group','spatial relation','person','creation','particular','power','act','action','content','message','animal','artifact','character','idea','action','person','cause','symbol','element','experience','member','kind','set','relative','class','mind','structure','feeling','change','emotion','performer','connection') or lex in (3,7,9,11,12,14,15,16,19,22,23,24,25,26) or lex>28): continue
        if lex>28 and e in ('bear','train','ship','dog','cat','bank','leg','arm','back','pass','house','fish','plant','club','chair','table','dress','coach','exercise','weather','charge','fire','foot','book','watch','face','run','fly','hand','conductor','general','name','position','work','wind','doctor','tax','design','place','home','drink','draw','wish','hope','program','head','body','store','present','note','oil','code','screen','ball','golf','organism','market','party','class','order','wear','play'): continue
        if e not in common and (not depth or e==syn[0]) and not (depth and e in ('soul','unit','body','member','act','action','object','place','point','group','plant','state','head','matter','one','event','animal','form','relation','activity','work','quality','feel','time','part','think','move','change','measure','structure','instrument','artifact','being')):
            for key in clues.get(e,[]): out[key] = max(out.get(key,0),2.9 if key not in general else 1.6)
    if depth<4:
        for h in hyp:
            for k,v in related(h,depth+1).items():
                if v>1 and k not in strict and k not in general: out[k]=max(out.get(k,0),v*.81)
    return out
def parts(w):
    rows = sorted(D[w],key=lambda x: (x[1][0].isupper(), x[2].startswith(('variant','old variant','(bound form)','(archaic)','used in '))))
    return [g.lower() for _,p,defs in rows[:2] for g in defs.split('/') if not g.startswith(('CL:', 'also pr.', 'variant of','surname ','old variant','Taiwan pr.'))]
def terms(g):
    g=re.sub(r'\([^)]*\)|\[[^]]*\]',' ',g)
    for sense in re.split(r'[,;]', g):
        x=' '.join(sense.split())
        x=re.sub('^(?:to |a |an |the )','',x)
        if x: yield x
def part(w):
    pp = pos.get(w,'')
    if pp.startswith('nr') and D[w][0][1][0].isupper(): return 'identity'
    if pp in ('t','tg'):return 'duration'
    return dict(a='quality',b='quality',c='link',d='adv',e='interject',f='direction',i='idioms',m='count',p='particles',q='units',r='pron',s='direction',u='particles',v='do',y='particles',z='quality').get(pp[:1])
def classify(w):
    if w in tags: return tags[w]
    parts_list = parts(w)
    gloss = '/'.join(parts_list)
    p = pos.get(w,'')
    if all(p[0].isupper() for t,p,g in D[w]):
        if re.search('county|city|province|prefecture|village|district|borough|municipality|town|metropolis',gloss):return ['city']
        if re.search('country|east asia|africa|latin america|europe|asean|republic|island nation|germany|britain|american|prefecture|united kingdom|australia|north america|korea|east asian|japan',gloss):return ['nations']
        if re.search('river|mountain|lake|island|peninsula|sea |valley|gulf',gloss):return ['terrain']
        if re.search('dynasty|emperor|kingdoms|bce|ancient|philosopher',gloss):return ['era']
    if '(idiom)' in gloss or p=='i': return ['idioms']
    if 'internet slang' in gloss: return ['slang']
    if re.search(r'\b(?:city|township|county|prefecture|district|province) in |\bcounty,|\bprovince,',gloss): return ['city']
    if re.search(r'\b(?:surname|personal name|given name)\b',gloss) and D[w][0][1][0].isupper():return ['identity']
    if '(linguistics)' in gloss: return ['grammar']
    if re.search(r'\(gaming\)|\(video games?\)',gloss):return ['play']
    if re.search('^(classifier for|measure word)',gloss):return ['units']
    if re.search(r'^(onom\.|onomatopoeia)',gloss):return ['interject']
    if p in ('c','r','u','y','d','p','q','e','f','m','t') and len(w)<=3: return [part(w)]
    points = Counter()
    senses=[]
    if part(w):points[part(w)]=.6
    if p=='ns':points['city']=.91
    if re.match(r'^\(slang\)|\(vulgar\)|\(coll\.\)|\(dialect\)',gloss):points['register']=1.1
    if re.search(r'\(biology\)|\(biol\.\)',gloss):points['bio']=4
    if re.search(r'\(math\)|\(math\.\)',gloss):points['calc']=4
    if re.search(r'\(chemistry\)|\(physics\)',gloss):points['physics']=4
    if '(computing)' in gloss:points['code']=3
    for i,g in enumerate(parts_list[:4]):
        for j,t in enumerate(terms(g)):
            wt=1/(1+.7*i+.38*j)
            if t in wn_en and t not in common:
                ids=wn_en[t]
                if g.startswith('to '): ids = [id for id in ids if id.endswith('-v')]
                elif p.startswith('n'): ids = [id for id in ids if id.endswith('-n')]
                elif p.startswith(('a','z')): ids = [id for id in ids if id.endswith('-a')]
                senses.extend((s,wt/(1+.42*k)) for k,s in enumerate(ids[:3]))
            if t not in common and not (g.startswith('to ') and t in ('bear','train','dog','ship','hand','course','market','work','book','place','arm','screen','hammer','hand','suit','drive','word','eye','watch','stone','order','race','stick','light','change','party','ring','type','head','form','position','coat','address','code','age','stop','bank','house','shop','father','mother','condition','point','class','store','state','seat','shape')):
                for key in clues.get(t,[]):points[key]+=wt*(6 if key not in general else 4.5)
            words=re.findall('[a-z-]+',t)
            for k,word in enumerate(words[:9]):
                if word in common or len(word)<3:continue
                if (word in ('organism','soul','people','member','relative','age','expert','instrument','field','quality','position','unit','form','person','human','young','body','about','condition','character','case','place','part','group','course','press','earth','right','way','means','kind','hand','agent','something','class','system','face','school','object','head','area','situation','material','man','girl','type','foot','woman','thing','born','back','power','set','line','book','point','name','common','event','matter','thing','life','death','act','standard','year','day','time','family','machine','center','society','mind','behavior') and len(words)>2): continue
                if g.startswith('to ') and word in ('bear','hand','bank','club','place','train','dog','arm','face','back','fly','coat','plant','house','chair','course','work','market','charge','screen','measure','head','book','table','seat','suit','exercise','ship','tax','class','court','foot','price','engineer','branch','stand','hammer','eye','brush','match','play','pay','sign','host','offer','branch','tax','room','park','fish','act','rule','season','part','condition','weather','order','fire','power','wind','counter','game','cover','plot','field','position','turn','show','state','sound','touch','course','group','name','use','iron','steel','organ','drive','key','pet','rock','card','doctor','diet','match','cash','age','father','cost','form','dress'):continue
                for term in sorted({word,word.rstrip('s')," ".join(words[k:k+2])," ".join(words[k:k+3])}):
                    for key in sorted(clues.get(term,[])):
                        if key in strict and len(words)>6:continue
                        points[key]+=wt*(2.75 if key not in general else 1.6)/(1+.45*k)
    if cow[w]:
        chosen={s for s,v in senses}
        senses.extend((s,(1.25 if s in chosen else .62)/(1+.26*i)) for i,s in enumerate(cow[w][:5]))
    extra=Counter()
    for s,weight in senses:
        for tag,v in related(s).items():
            if parent[tag] in ("weather","politics","news","gaming","fashion"): continue
            extra[tag]=max(extra[tag],weight*v)
    points.update(extra)
    if not points or max(points.values())<.8:
        if '(coll.)' in gloss: points['register']+=.86
        elif '(idiom)' in gloss:points['idioms']+=2
        elif any(g.startswith('to ') for g in parts_list[:2]):points['do']+=.65
        elif p.startswith('nr') or (D[w][0][1][0].isupper() and p!='ns'):points['identity']+=.77
        elif p=='ns':points['city']+=1
        elif not part(w):points['idea']+=.55
    top=sorted(points.items(),key=lambda x:(-x[1],x[0]))
    return [top[0][0]]

rows=[]
stats=defaultdict(list)
for w in all_words:
    topics_for_word=classify(w)
    for tag in topics_for_word: stats[tag].append(w)
    rows.append([w,hsk.get(w,0),*[index[t] for t in topics_for_word]])
obj={'groups':groups,'domains':domains,'topics':topics,
     'ranked':len(head),'words':rows,'credits':'See WORDS-LICENSE.txt. Adapted vocabulary data CC BY-SA 4.0.'}
assert all(t in stats for t in index)
assert all_words[:len(head)] == sorted(head,key=lambda w:(-norm(w),w)), 'head cutoff'
Path('addon/word-supplement.json').write_text(json.dumps(supp,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
out=Path('addon/word-catalog.json')
out.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
print(len(head),len(rows),len(supp),len(groups),len(domains),len(topics),sum(len(w)>1 for w in all_words[:len(head)]))
print(' '.join(f'{t}={len(stats[t])}' for t in index))
if len(sys.argv)>2:
    Path(sys.argv[2]).write_text(''.join(t+' '+' '.join(stats[t])+'\n' for t in index),encoding='utf-8')
