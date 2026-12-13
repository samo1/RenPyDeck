// Drag-to-scroll for an HTML game, injected into every frame of the page by
// renpydeck/webplayer.py. The browser-side twin of renpydeck/touchscroll.py.
//
// In the Steam Deck's gaming mode the touchscreen is delivered as a mouse, so
// a finger drag reaches the page as a mouse press and a mouse move, which
// selects text rather than scrolling. Here a drag with the primary button
// scrolls whatever is under it instead:
//
// - A press only becomes a scroll once it has moved past a small threshold, so
//   a tap still clicks as usual. Once it has, the click that would follow the
//   release is swallowed, and any text selection it started is cleared.
// - It scrolls the nearest element under the press that can scroll that way,
//   the page itself included. Where nothing can, the drag is left to the page.
// - Form fields, canvases and elements marked draggable keep their own drags.
// - Letting go of a flick keeps the content moving and slows it down.
//
// Real touch (and pen) input is left alone: WebKit scrolls by touch itself.
(() => {
    "use strict";

    const THRESHOLD = 8; // CSS pixels a press moves before it is a scroll
    const FRICTION = 0.05; // share of its speed a glide keeps per second
    const MINIMUM_SPEED = 30; // pixels per second below which a glide stops
    const OWN_DRAG = "input, textarea, select, canvas, [contenteditable], [draggable='true']";

    let press = null; // the drag under way: where it started and what it scrolls
    let suppressClick = false;
    let glide = 0; // requestAnimationFrame id of a running glide

    function scrollsAlong(element, vertical) {
        const root = document.scrollingElement;
        if (element === root) {
            const blocked = (style) =>
                /hidden|clip/.test(vertical ? style.overflowY : style.overflowX);
            if (blocked(getComputedStyle(document.documentElement)) ||
                (document.body && blocked(getComputedStyle(document.body)))) {
                return false;
            }
        } else {
            const style = getComputedStyle(element);
            if (!/auto|scroll|overlay/.test(vertical ? style.overflowY : style.overflowX)) {
                return false;
            }
        }
        return vertical
            ? element.scrollHeight > element.clientHeight
            : element.scrollWidth > element.clientWidth;
    }

    function scrollerFor(target, vertical) {
        const root = document.scrollingElement;
        for (let element = target; element && element !== root; element = element.parentElement) {
            if (element instanceof Element && scrollsAlong(element, vertical)) {
                return element;
            }
        }
        return root && scrollsAlong(root, vertical) ? root : null;
    }

    function stopGlide() {
        if (glide) {
            cancelAnimationFrame(glide);
            glide = 0;
        }
    }

    function startGlide(scroller, speedX, speedY) {
        let last = performance.now();
        const step = (now) => {
            const elapsed = (now - last) / 1000;
            last = now;
            const beforeX = scroller.scrollLeft;
            const beforeY = scroller.scrollTop;
            scroller.scrollTo({
                left: beforeX + speedX * elapsed,
                top: beforeY + speedY * elapsed,
                behavior: "instant",
            });
            const decay = Math.pow(FRICTION, elapsed);
            speedX *= decay;
            speedY *= decay;
            const moved = scroller.scrollLeft !== beforeX || scroller.scrollTop !== beforeY;
            glide = moved && Math.hypot(speedX, speedY) >= MINIMUM_SPEED
                ? requestAnimationFrame(step)
                : 0;
        };
        glide = requestAnimationFrame(step);
    }

    addEventListener("pointerdown", (event) => {
        stopGlide();
        suppressClick = false;
        press = null;
        if (event.pointerType !== "mouse" || event.button !== 0 || !event.isPrimary) {
            return;
        }
        const target = event.target instanceof Element ? event.target : null;
        if (target && target.closest(OWN_DRAG)) {
            return;
        }
        press = {
            target,
            x: event.clientX,
            y: event.clientY,
            scroller: null,
            lastX: event.clientX,
            lastY: event.clientY,
            lastTime: event.timeStamp,
            speedX: 0,
            speedY: 0,
        };
    }, true);

    addEventListener("pointermove", (event) => {
        if (!press || event.pointerType !== "mouse") {
            return;
        }
        if (!(event.buttons & 1)) {
            press = null; // the release happened where we did not see it
            return;
        }
        if (!press.scroller) {
            const dx = event.clientX - press.x;
            const dy = event.clientY - press.y;
            if (Math.hypot(dx, dy) < THRESHOLD) {
                return;
            }
            const vertical = Math.abs(dy) >= Math.abs(dx);
            const scroller = scrollerFor(press.target, vertical);
            if (!scroller) {
                press = null; // nothing to scroll that way: the drag is the page's
                return;
            }
            press.scroller = scroller;
            press.startLeft = scroller.scrollLeft;
            press.startTop = scroller.scrollTop;
        }

        const elapsed = (event.timeStamp - press.lastTime) / 1000;
        if (elapsed > 0) {
            // The content moves opposite to the finger.
            press.speedX = -(event.clientX - press.lastX) / elapsed;
            press.speedY = -(event.clientY - press.lastY) / elapsed;
        }
        press.lastX = event.clientX;
        press.lastY = event.clientY;
        press.lastTime = event.timeStamp;

        press.scroller.scrollTo({
            left: press.startLeft - (event.clientX - press.x),
            top: press.startTop - (event.clientY - press.y),
            behavior: "instant",
        });
        getSelection()?.removeAllRanges();
        event.preventDefault();
    }, true);

    function release(event) {
        if (!press || event.pointerType !== "mouse") {
            return;
        }
        const { scroller, speedX, speedY, lastTime } = press;
        press = null;
        if (!scroller) {
            return;
        }
        suppressClick = event.type === "pointerup";
        // A finger held still before letting go has no speed left.
        if (event.timeStamp - lastTime < 100 && Math.hypot(speedX, speedY) > MINIMUM_SPEED) {
            startGlide(scroller, speedX, speedY);
        }
    }

    addEventListener("pointerup", release, true);
    addEventListener("pointercancel", release, true);

    addEventListener("click", (event) => {
        if (suppressClick) {
            suppressClick = false;
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);

    // Images and links can be dragged out of the page by default, which would
    // end the pointer events mid-scroll. Elements made draggable on purpose
    // never get this far (see OWN_DRAG).
    addEventListener("dragstart", (event) => {
        if (press) {
            event.preventDefault();
        }
    }, true);

    addEventListener("selectstart", (event) => {
        if (press && press.scroller) {
            event.preventDefault();
        }
    }, true);
})();
