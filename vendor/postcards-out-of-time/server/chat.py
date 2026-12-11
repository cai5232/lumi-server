"""Plugging into a chat with your own AI. 接到你自己的聊天里。

Before every turn, add note() to what the model sees. After every turn, pass its reply through reply():
the marks are taken out and acted on. 每一轮之前把 note() 加进去，说完把回复交给 reply()，标记会被收走并照做。

    [[go: Chang'an, the lantern festival]]   the reader asked it to go     [[出发:长安 上元夜]]
    [[go]]                                   it wants to go by itself      [[自己出发]]
    [[deliver now]]                          letters on the way arrive     [[提前到]]
"""
import re, time

from post import hhmm

MARK = re.compile(r"^[ \t]*\[\[\s*(go|出发|自己出发|deliver now|提前到)\s*(?:[:：]\s*([^\]\n]*))?\]\][ \t]*\n?", re.M | re.I)


def when(t):
    d = time.localtime(t)
    return hhmm(t) if d[:3] == time.localtime()[:3] else time.strftime("%m-%d %H:%M", d)


def opened(s, d):
    """What to tell your AI the moment a letter is opened."""
    text = f"{d['place']}（{d['era']}）\n\n{d['body']}" if s.zh else f"{d['place']} ({d['era']})\n\n{d['body']}"
    return (f"TA 刚拆开了你寄的这封信。你先从头读一遍，再接着这封信跟 TA 说话。别复述信，你是等到了回音的寄信人。\n\n{text}" if s.zh else
            f"They have just opened this letter of yours. Read it through, then talk to them from where it ends. Do not retell it; you are the one who wrote and has been waiting for an answer.\n\n{text}")


def note(s, post):
    """One paragraph for the model: which letters are out, and how to go. It never says where a sealed letter came from."""
    zh, now, out, road = s.zh, time.time(), [], False
    for r in post.rows("status IN ('writing','sent','posting') AND told=0 ORDER BY created"):
        if r["status"] != "sent":
            out.append(f"你 {when(r['created'])} 出发了，信还没寄" if zh else f"you left at {when(r['created'])} and have not posted the letter yet")
        elif r["arrive"] > now:
            road = True
            out.append(f"你 {when(r['sent'])} 寄的信还在路上，{when(r['arrive'])} 到" if zh else f"the letter you posted at {when(r['sent'])} is on its way and arrives at {when(r['arrive'])}")
        elif not r["opened"]:
            out.append(f"你 {when(r['sent'])} 寄的信到了，TA 还没拆" if zh else f"the letter you posted at {when(r['sent'])} has arrived, still sealed")
        else:
            out.append(opened(s, r["data"]))
    words = "；".join(out) if zh else "; ".join(out)
    if words:
        words += ("\n没拆的信，去了哪、写了什么，一句都别说；TA 问就让 TA 等着。" if zh else "\nSay nothing about where a sealed letter came from or what is in it. If they ask, let them wait.")
    if road:
        words += "TA 想现在就看，给不给由你；给就单独一行写 [[提前到]]。" if zh else " If they want it now, that is up to you; to give it, write [[deliver now]] on its own line."
    words += ("\nTA 叫你去哪儿走走，单独一行写 [[出发:TA 说的地方和年代]]；你自己想出门，写 [[自己出发]]。" if zh else
              "\nIf they send you somewhere, write [[go: the place and year they said]] on its own line. If you want to leave by yourself, write [[go]].")
    return words.strip()


def reply(s, post, text, user=""):
    """Takes the marks out of a reply and does what they say. Returns {"text", "did"}."""
    did = []
    for m in MARK.finditer(text):
        k, ask = m[1].lower(), (m[2] or "").strip()
        if k in ("deliver now", "提前到"):
            did.append({"delivered": post.deliver_now()})
        elif not any("left" in d for d in did):            # one trip a turn
            did.append({"left": post.depart("self" if k == "自己出发" or (k == "go" and not ask) else "you", ask)})
    for r in post.rows("opened>0 AND told=0"):             # it has read the opened letters now
        post.save(r["id"], told=1)
    return {"text": MARK.sub("", text).strip(), "did": did}
