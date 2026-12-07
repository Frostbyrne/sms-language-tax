# Extract 3GPP TS 23.038 GSM 7-bit locking + single shift tables from AOSP GsmAlphabet.java (Apache-2.0)
import re, json, sys
src = open(sys.argv[1], encoding='utf-8').read().split('\n')
def block(start, end):
    return '\n'.join(src[start-1:end])
def parse(text):
    body = text[text.index('{')+1: text.rindex('}')]
    # strip comments
    body = re.sub(r'/\*.*?\*/', '', body, flags=re.S)
    out, cur, i, have = [], [], 0, False
    while i < len(body):
        c = body[i]
        if c == '/' and body[i+1] == '/':
            i = body.index('\n', i); continue
        if c == '"':
            j = i+1; s = []
            while body[j] != '"':
                if body[j] == '\\':
                    e = body[j+1]
                    if e == 'u':
                        s.append(chr(int(body[j+2:j+6], 16))); j += 6; continue
                    s.append({'n':'\n','r':'\r','f':'\f','t':'\t','"':'"','\\':'\\',"'":"'",'0':'\0'}[e]); j += 2; continue
                s.append(body[j]); j += 1
            cur.append(''.join(s)); have = True; i = j+1; continue
        if c == ',':
            if have: out.append(''.join(cur))
            cur, have = [], False
        i += 1
    if have: out.append(''.join(cur))
    return out
lock = parse(block(1168, 1356)); shift = parse(block(1362, 1492))
print(len(lock), [len(x) for x in lock], file=sys.stderr)
print(len(shift), [len(x) for x in shift], file=sys.stderr)
json.dump({'locking': lock, 'shift': shift}, open(sys.argv[2], 'w'), ensure_ascii=False)
