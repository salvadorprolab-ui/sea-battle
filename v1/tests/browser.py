"""Run against a local server using Playwright and Chromium."""
import base64
import json
import os
import shutil

from playwright.sync_api import sync_playwright, expect

URL = os.environ.get("GAME_URL", "http://127.0.0.1:8000")
errors = []
voices = []


def inspect(frame):
    m = json.loads(frame)
    if m["type"] == "voice":
        voices.append(len(base64.b64decode(m["body"])))


def page(browser, path=""):
    tab = browser.new_page(has_touch=True, permissions=["microphone"], viewport={"width": 390, "height": 844})
    tab.on("pageerror", lambda exc: errors.append(str(exc)))
    tab.on("websocket", lambda ws: ws.on("framereceived", inspect))
    tab.set_default_timeout(5000)
    tab.add_init_script("""window.WebSocket=class extends WebSocket {
        constructor(...args){ super(...args); window.testSocket=this }
    }""")
    tab.goto(URL + "/" + path)
    return tab


def gestures(tab):
    """Choose legal placements from the visible board and dispatch touch events."""
    cdp = tab.context.new_cdp_session(tab)
    grid = tab.locator("#myGrid")
    box = grid.bounding_box()

    def touch(kind, n):
        point = {"x": box["x"]+(n%10+.5)*box["width"]/10,
                 "y": box["y"]+(n//10+.5)*box["height"]/10}
        cdp.send("Input.dispatchTouchEvent", dict(type=kind, touchPoints=[] if kind == "touchEnd" else [point]))

    def cells():
        return grid.locator(".ship").evaluate_all("""ships=>ships.map(s=>{
            const [x,y,w,h]=['left','top','width','height'].map(k=>parseInt(s.style[k])/10)
            return Array.from({length:w*h},(_,i)=>x+10*y+i*(w>1?1:10))
        })""")

    for rotate in (False, True):
        for _ in range(20):
            before = cells()
            for i, ship in enumerate(before):
                if rotate and len(ship) == 1:
                    continue
                direction = 1 if len(ship) == 1 else ship[1]-ship[0]
                step = 11-direction if rotate else direction
                blocked = [n for j, other in enumerate(before) if j != i for n in other]
                for start in ([ship[0]] if rotate else range(100)):
                    after = [start+k*step for k in range(len(ship))]
                    if after == ship or after[-1] >= 100 or (step == 1 and start%10+len(ship) > 10):
                        continue
                    if any(abs(a%10-b%10)<=1 and abs(a//10-b//10)<=1 for a in after for b in blocked):
                        continue
                    touch("touchStart", ship[0])
                    if not rotate:
                        touch("touchMove", start)
                    touch("touchEnd", start)
                    assert cells()[i] == after
                    break
                else:
                    continue
                break
            else:
                tab.click("#shuffle")
                continue
            break
        else:
            raise AssertionError("No legal placement found")
    cdp.detach()
    print("Touch drag and rotation OK")


def run(browser):
    a = page(browser)
    a.click("#btnModeSolo")
    expect(a.locator("#myGrid .ship svg")).to_have_count(10)
    gestures(a)
    a.click("#btnStartBattle")
    a.click("#enemyGrid button")
    expect(a.locator("#counter")).to_contain_text("Выстрелов 1")
    a.click("#btnHome")
    a.click("#leave")
    print("Solo OK")
    a.click("#btnModeDuo")
    a.click("#btnHostCreate")
    a.wait_for_selector("#room")
    code = a.locator("#room").inner_text()
    b = page(browser, "?room=" + code)
    for tab in [a, b]:
        tab.click("#btnStartBattle")
    expect(a.locator("#status")).to_have_text("Ваш ход")
    expect(b.locator("#enemyGrid :enabled")).to_have_count(0)
    b.evaluate("testSocket.close()")
    expect(a.locator("#status")).to_contain_text("восстановления")
    expect(a.locator("#status")).to_have_text("Ваш ход")
    expect(b.locator("#connection")).to_have_text(code)
    print("Reconnect OK")
    a.click("#btnChat")
    text = "<img src=x onerror=alert(1)>"
    a.fill("#message", text)
    a.press("#message", "Enter")
    expect(b.locator("#badge")).to_have_text("1")
    b.click("#btnChat")
    expect(b.locator("#history")).to_contain_text(text)
    expect(b.locator("#history img")).to_have_count(0)
    print("Duel and text OK")
    b.click("#record")
    b.wait_for_selector("#record.active")
    b.wait_for_timeout(400)
    b.click("#cancel")
    expect(a.locator("#history button")).to_have_count(0)
    b.click("#record")
    b.wait_for_selector("#record.active")
    a.wait_for_selector("#history button", timeout=13500)
    expect(b.locator("#record")).to_contain_text("Записать")
    assert len(voices) == 2 and all(290000 < n <= 320000 for n in voices), voices
    a.click("#record")
    a.wait_for_selector("#record.active")
    a.wait_for_timeout(600)
    a.click("#record")
    expect(b.locator("#history button")).to_have_count(2)
    assert 3200 <= voices[-1] < 64000
    print("Voice OK", voices)
    for tab in [a, b]:
        tab.click("#radio .close")
    # Use only the second player's own board to drive a deterministic victory.
    targets = b.locator("#myGrid .ship").evaluate_all("""ships=>ships.flatMap(s=>{
        const [x,y,w,h]=['left','top','width','height'].map(k=>parseInt(s.style[k])/10)
        return Array.from({length:w*h},(_,i)=>x+10*y+i*(w>1?1:10))
    })""")
    assert len(targets) == 20
    for i, n in enumerate(targets):
        a.locator("#enemyGrid button").nth(n).click()
        a.wait_for_timeout(155)
    expect(a.locator("#status")).to_have_text("Победа!")
    expect(b.locator("#status")).to_have_text("Поражение")
    expect(a.locator("#fleet .dead")).to_have_count(10)
    a.click("#again")
    expect(b.locator("#again")).to_have_text("Принять реванш")
    b.click("#again")
    for tab in [a, b]:
        tab.click("#btnStartBattle")
    expect(b.locator("#status")).to_have_text("Ваш ход")
    assert not errors, errors
    print("Victory and rematch OK")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--use-fake-device-for-media-stream"])
        run(browser)
        browser.close()
