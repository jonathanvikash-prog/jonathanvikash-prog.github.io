/* =========================================================
   Jonathan Bernard — Portfolio interactions
   Vanilla JS, no dependencies. The 3D hero lives in scene.js.
   ========================================================= */

(function () {

    "use strict";

    window.__portfolioReady = true;

    const root = document.documentElement;
    const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const desktopNavQuery = window.matchMedia("(min-width: 1000px)");

    const $ = (selector, context = document) => context.querySelector(selector);
    const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const reduceMotion = () => reduceMotionQuery.matches;
    const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    function rafThrottle(callback) {
        let queued = false;
        return function () {
            if (queued) {
                return;
            }
            queued = true;
            requestAnimationFrame(function () {
                queued = false;
                callback();
            });
        };
    }

    function safely(name, fn) {
        try {
            return fn();
        } catch (error) {
            console.warn("[portfolio] " + name + " failed:", error);
            return undefined;
        }
    }

    function announce(message) {
        const region = $("#live-region");
        if (!region) {
            return;
        }
        region.textContent = "";
        setTimeout(function () {
            region.textContent = message;
        }, 40);
    }


    /* =========================================
       HEADER: progress, hide on scroll,
       active section, mobile menu
       ========================================= */

    function initHeader() {

        const header = $("#site-header");
        const menuButton = $("#menu-button");
        const links = $$(".nav-links a");
        const progressBar = $(".scroll-progress span");
        const sections = links.map((link) => document.getElementById(link.hash.slice(1))).filter(Boolean);
        const isOpen = () => root.classList.contains("menu-open");

        let lastY = window.scrollY;
        let activeId = null;

        function setActive(id) {
            if (id === activeId) {
                return;
            }
            activeId = id;
            links.forEach(function (link) {
                if (link.hash === "#" + id) {
                    link.setAttribute("aria-current", "location");
                } else {
                    link.removeAttribute("aria-current");
                }
            });
        }

        function onScroll() {

            const y = window.scrollY;
            const scrollMax = document.documentElement.scrollHeight - innerHeight;

            if (progressBar) {
                progressBar.style.transform = "scaleX(" + (scrollMax > 0 ? clamp(y / scrollMax, 0, 1) : 0) + ")";
            }

            header.classList.toggle("is-scrolled", y > 24);

            /* Hide while reading downwards, return on the way up */
            const dy = y - lastY;
            if (!isOpen() && !header.contains(document.activeElement)) {
                if (y > innerHeight * 0.7 && dy > 6) {
                    header.classList.add("is-hidden");
                } else if (dy < -6 || y < innerHeight * 0.5) {
                    header.classList.remove("is-hidden");
                }
            }
            lastY = y;

            const line = innerHeight * 0.35;
            let current = null;
            sections.forEach(function (section) {
                if (section.getBoundingClientRect().top <= line) {
                    current = section.id;
                }
            });
            if (sections.length && y + innerHeight >= document.documentElement.scrollHeight - 4) {
                current = sections[sections.length - 1].id;
            }
            setActive(current);
        }

        window.addEventListener("scroll", rafThrottle(onScroll), { passive: true });
        window.addEventListener("resize", rafThrottle(onScroll));
        header.addEventListener("focusin", () => header.classList.remove("is-hidden"));
        onScroll();

        /* Mobile menu */
        const main = $("#main");
        const footer = $(".site-footer");

        function setMenu(open) {
            root.classList.toggle("menu-open", open);
            menuButton.setAttribute("aria-expanded", String(open));
            menuButton.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
            [main, footer].forEach(function (element) {
                if (element) {
                    element.inert = open;
                }
            });
            if (open && links[0]) {
                setTimeout(() => links[0].focus({ preventScroll: true }), 80);
            }
        }

        menuButton.addEventListener("click", () => setMenu(!isOpen()));

        $$(".site-nav a").forEach(function (link) {
            link.addEventListener("click", function () {
                if (isOpen()) {
                    setMenu(false);
                }
            });
        });

        $(".brand-name").addEventListener("click", function () {
            if (isOpen()) {
                setMenu(false);
            }
        });

        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape" && isOpen()) {
                setMenu(false);
                menuButton.focus();
            }
        });

        if (desktopNavQuery.addEventListener) {
            desktopNavQuery.addEventListener("change", function (event) {
                if (event.matches && isOpen()) {
                    setMenu(false);
                }
            });
        }
    }


    /* =========================================
       REVEALS (+ portrait lock, deck deal)
       ========================================= */

    function initReveal() {

        const elements = $$("[data-reveal]");
        const portrait = $("[data-lock]");
        const deck = $("[data-deck]");

        if (reduceMotion() || !("IntersectionObserver" in window)) {
            elements.forEach((element) => element.classList.add("is-visible"));
            if (portrait) { portrait.classList.add("is-locked"); }
            if (deck) { deck.classList.add("is-dealt", "is-settled"); }
            return;
        }

        const observer = new IntersectionObserver(function (entries) {
            let order = 0;
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) {
                    return;
                }
                entry.target.style.setProperty("--stagger", String(Math.min(order, 5)));
                entry.target.classList.add("is-visible");
                observer.unobserve(entry.target);
                order += 1;
            });
        }, { rootMargin: "0px 0px -8% 0px", threshold: 0 });

        elements.forEach((element) => observer.observe(element));

        const once = function (element, className, threshold) {
            if (!element) {
                return;
            }
            const io = new IntersectionObserver(function (entries) {
                if (entries[0].isIntersecting) {
                    element.classList.add(className);
                    io.disconnect();
                }
            }, { threshold: threshold });
            io.observe(element);
        };

        once(portrait, "is-locked", 0.45);
        once(deck, "is-dealt", 0.2);

        /* Once dealt, drop the stagger so hover responds instantly */
        if (deck) {
            const settle = new MutationObserver(function () {
                if (deck.classList.contains("is-dealt")) {
                    settle.disconnect();
                    setTimeout(() => deck.classList.add("is-settled"), 1600);
                }
            });
            settle.observe(deck, { attributes: true, attributeFilter: ["class"] });
        }
    }


    /* =========================================
       LIGHTBOX
       ========================================= */

    function createLightbox() {

        const dialog = $("#lightbox");

        if (!dialog || typeof dialog.showModal !== "function") {
            return {
                open: function (items, index) {
                    window.open(items[index].src, "_blank", "noopener");
                }
            };
        }

        const image = $(".lightbox-img", dialog);
        const caption = $("#lightbox-caption");
        const counter = $(".lightbox-count", dialog);
        const stage = $(".lightbox-stage", dialog);

        let items = [];
        let index = 0;
        let options = {};
        let closing = false;
        let swapToken = 0;
        let suppressClick = false;

        function preload(i) {
            const item = items[(i + items.length) % items.length];
            if (item) {
                const img = new Image();
                img.decoding = "async";
                img.src = item.src;
            }
        }

        function setMeta() {
            caption.textContent = items[index].caption || "";
            counter.textContent = items.length > 1 ? (index + 1) + " / " + items.length : "";
        }

        function show(nextIndex, direction) {

            if (items.length < 2) {
                return;
            }

            index = (nextIndex + items.length) % items.length;
            const item = items[index];
            const token = ++swapToken;

            setMeta();
            preload(index + 1);
            preload(index - 1);

            if (reduceMotion() || !image.animate) {
                image.src = item.src;
                image.alt = item.alt || "";
                return;
            }

            const out = image.animate(
                [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(" + (-direction * 26) + "px)" }],
                { duration: 140, easing: "ease-in", fill: "forwards" }
            );

            out.onfinish = function () {
                if (token !== swapToken) {
                    return;
                }
                image.src = item.src;
                image.alt = item.alt || "";
                const ready = image.decode ? image.decode() : Promise.resolve();
                ready.catch(function () {}).then(function () {
                    if (token !== swapToken) {
                        return;
                    }
                    out.cancel();
                    image.animate(
                        [{ opacity: 0, transform: "translateX(" + (direction * 26) + "px)" }, { opacity: 1, transform: "none" }],
                        { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
                    );
                });
            };
        }

        function flipFrom(origin, item) {

            if (!origin || reduceMotion() || !image.animate) {
                return;
            }

            const from = origin.getBoundingClientRect();
            const to = image.getBoundingClientRect();

            if (!from.width || !to.width || !to.height) {
                return;
            }

            const naturalWidth = item.w || origin.naturalWidth;
            const naturalHeight = item.h || origin.naturalHeight;
            const fit = getComputedStyle(origin).objectFit;
            let fromWidth = from.width;
            let fromHeight = from.height;

            if (fit === "contain" && naturalWidth && naturalHeight) {
                const scale = Math.min(from.width / naturalWidth, from.height / naturalHeight);
                fromWidth = naturalWidth * scale;
                fromHeight = naturalHeight * scale;
            }

            const dx = (from.left + from.width / 2) - (to.left + to.width / 2);
            const dy = (from.top + from.height / 2) - (to.top + to.height / 2);
            const radius = getComputedStyle(origin).borderRadius;

            image.animate(
                [
                    {
                        transform: "translate(" + dx + "px, " + dy + "px) scale(" + (fromWidth / to.width) + ", " + (fromHeight / to.height) + ")",
                        borderRadius: radius && radius !== "0px" ? radius : "6px"
                    },
                    { transform: "none", borderRadius: "10px" }
                ],
                { duration: 460, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
            );
        }

        function open(list, startIndex, openOptions) {

            if (!list || !list.length) {
                return;
            }

            items = list;
            options = openOptions || {};
            index = clamp(startIndex || 0, 0, items.length - 1);
            swapToken++;

            const item = items[index];
            if (image.getAnimations) {
                image.getAnimations().forEach((animation) => animation.cancel());
            }
            image.src = item.src;
            image.alt = item.alt || "";
            setMeta();

            dialog.classList.toggle("is-single", items.length < 2);
            dialog.showModal();
            root.classList.add("lightbox-open");

            requestAnimationFrame(() => dialog.classList.add("is-open"));
            flipFrom(options.origin, item);

            if (items.length > 1) {
                preload(index + 1);
                preload(index - 1);
            }
        }

        function close() {

            if (closing || !dialog.open) {
                return;
            }

            closing = true;
            dialog.classList.remove("is-open");

            const finish = function () {
                dialog.close();
                closing = false;
                root.classList.remove("lightbox-open");
                if (typeof options.onClose === "function") {
                    options.onClose(index);
                }
                const target = typeof options.focusTarget === "function" ? options.focusTarget(index) : null;
                if (target && document.contains(target)) {
                    target.focus({ preventScroll: true });
                }
            };

            if (reduceMotion() || !image.animate) {
                finish();
                return;
            }

            const animation = image.animate(
                [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.96)" }],
                { duration: 200, easing: "ease-in", fill: "forwards" }
            );
            animation.onfinish = function () {
                finish();
                animation.cancel();
            };
        }

        $(".lightbox-close", dialog).addEventListener("click", close);
        $(".lightbox-prev", dialog).addEventListener("click", () => show(index - 1, -1));
        $(".lightbox-next", dialog).addEventListener("click", () => show(index + 1, 1));

        dialog.addEventListener("cancel", function (event) {
            event.preventDefault();
            close();
        });

        dialog.addEventListener("click", function (event) {
            if (suppressClick) {
                suppressClick = false;
                return;
            }
            if (event.target === dialog || event.target === stage) {
                close();
            }
        });

        dialog.addEventListener("keydown", function (event) {
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                show(index - 1, -1);
            } else if (event.key === "ArrowRight") {
                event.preventDefault();
                show(index + 1, 1);
            }
        });

        let startX = 0;
        let startY = 0;
        let tracking = false;

        stage.addEventListener("pointerdown", function (event) {
            tracking = true;
            startX = event.clientX;
            startY = event.clientY;
        });

        stage.addEventListener("pointerup", function (event) {
            if (!tracking) {
                return;
            }
            tracking = false;
            const dx = event.clientX - startX;
            const dy = event.clientY - startY;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) {
                suppressClick = true;
                show(index + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
            } else if (dy > 90 && dy > Math.abs(dx) * 1.5) {
                suppressClick = true;
                close();
            }
        });

        stage.addEventListener("pointercancel", () => { tracking = false; });

        return { open: open };
    }


    /* =========================================
       PROJECTS: photo frames, details,
       horizontal conveyor on desktop
       ========================================= */

    function initProjects(lightbox) {

        const section = $("[data-projects]");

        if (!section) {
            return;
        }

        const line = $("[data-line]", section);
        const sticky = $(".line-sticky", line);
        const track = $("[data-track]", line);
        const panels = $$("[data-project]", track);
        const indexButtons = $$(".line-index button", line);
        const progress = $(".line-progress", line);

        /* ---------- Photo frame + filmstrip ---------- */

        panels.forEach(function (panel) {

            const frame = $("[data-frame]", panel);
            const open = $(".frame-open", frame);
            const img = $(".frame-img", frame);
            const metaIndex = $("[data-frame-index]", frame);
            const metaSize = $("[data-frame-size]", frame);
            const thumbs = $$(".thumb", panel);
            const title = $("h3", panel).textContent.trim();
            let current = 0;

            const setBackdrop = function () {
                frame.style.setProperty("--bg", 'url("' + (img.currentSrc || img.src) + '")');
            };
            if (img.complete && img.naturalWidth) {
                setBackdrop();
            }
            img.addEventListener("load", setBackdrop);

            function select(i, animate) {
                const thumb = thumbs[i];
                if (!thumb) {
                    return;
                }
                current = i;
                thumbs.forEach((t, j) => t.setAttribute("aria-pressed", j === i ? "true" : "false"));
                img.src = thumb.dataset.src;
                img.alt = thumb.dataset.alt;
                img.width = Number(thumb.dataset.w);
                img.height = Number(thumb.dataset.h);
                metaIndex.textContent = (i + 1) + " / " + thumbs.length;
                metaSize.textContent = thumb.dataset.w + " × " + thumb.dataset.h;
                if (animate && !reduceMotion()) {
                    frame.classList.remove("is-scanning");
                    void frame.offsetWidth;
                    frame.classList.add("is-scanning");
                }
            }

            frame.addEventListener("animationend", function (event) {
                if (event.animationName === "frame-beam") {
                    frame.classList.remove("is-scanning");
                }
            });

            thumbs.forEach(function (thumb, i) {
                thumb.addEventListener("click", function () {
                    if (i !== current) {
                        select(i, true);
                    }
                });
            });

            open.addEventListener("click", function () {
                const items = thumbs.map((t) => ({
                    src: t.dataset.src,
                    alt: t.dataset.alt,
                    caption: title,
                    w: Number(t.dataset.w),
                    h: Number(t.dataset.h)
                }));
                lightbox.open(items, current, {
                    origin: img,
                    onClose: (last) => { if (last !== current) { select(last, false); } },
                    focusTarget: () => open
                });
            });

            /* Details toggle (stacked layout only) */
            const toggle = $(".more-toggle", panel);
            const more = $(".project-more", panel);
            const label = toggle ? $(".toggle-text", toggle) : null;
            if (toggle && more) {
                toggle.addEventListener("click", function () {
                    const openState = toggle.getAttribute("aria-expanded") !== "true";
                    toggle.setAttribute("aria-expanded", String(openState));
                    more.classList.toggle("is-open", openState);
                    if (label) {
                        label.textContent = openState ? "Hide details" : "Show details";
                    }
                });
            }
        });


        /* ---------- Horizontal conveyor ---------- */

        const wideQuery = window.matchMedia("(min-width: 1100px) and (min-height: 660px)");
        let enabled = false;
        let start = 0;
        let distance = 0;
        let maxShift = 0;
        let active = -1;

        function setActive(i) {
            if (i === active) {
                return;
            }
            active = i;
            panels.forEach((p, j) => p.classList.toggle("is-active", j === i));
            indexButtons.forEach((b, j) => b.classList.toggle("is-active", j === i));
        }

        function disable() {
            enabled = false;
            root.classList.remove("is-line");
            track.style.removeProperty("--tx");
            line.style.removeProperty("--line-h");
            panels.forEach((p) => p.classList.remove("is-active"));
            active = -1;
        }

        function contentFits() {
            return panels.every(function (panel) {
                const blocks = [".project-head", ".project-features", ".project-focus"].map((s) => $(s, panel));
                return panel.scrollHeight <= panel.clientHeight + 2 &&
                    blocks.every((block) => !block || block.scrollHeight <= block.clientHeight + 2);
            });
        }

        function measure() {

            if (!wideQuery.matches || reduceMotion()) {
                disable();
                return;
            }

            root.classList.add("is-line");
            line.style.setProperty("--panel-h", Math.round(Math.min(700, innerHeight - 200)) + "px");

            if (!contentFits()) {
                disable();
                return;
            }

            maxShift = Math.max(0, track.scrollWidth - sticky.clientWidth);
            distance = maxShift;
            line.style.setProperty("--line-h", (innerHeight + distance) + "px");
            start = line.getBoundingClientRect().top + window.scrollY;
            enabled = true;
            update();
        }

        function update() {
            if (!enabled) {
                return;
            }
            const p = clamp((window.scrollY - start) / Math.max(1, distance), 0, 1);
            const tx = -p * maxShift;
            track.style.setProperty("--tx", tx.toFixed(1) + "px");
            line.style.setProperty("--belt", tx.toFixed(1) + "px");
            progress.style.setProperty("--p", p.toFixed(4));

            const centre = innerWidth / 2;
            let best = 0;
            let bestDistance = Infinity;
            panels.forEach(function (panel, i) {
                const r = panel.getBoundingClientRect();
                const d = Math.abs(r.left + r.width / 2 - centre);
                if (d < bestDistance) {
                    bestDistance = d;
                    best = i;
                }
            });
            setActive(best);
        }

        function scrollToPanel(i, smooth) {
            if (!enabled) {
                return;
            }
            const panel = panels[i];
            const shift = clamp(panel.offsetLeft - (sticky.clientWidth - panel.offsetWidth) / 2, 0, maxShift);
            sticky.scrollLeft = 0;
            window.scrollTo({ top: start + shift, behavior: smooth && !reduceMotion() ? "smooth" : "instant" });
        }

        indexButtons.forEach((button, i) => button.addEventListener("click", () => scrollToPanel(i, true)));

        /* Keyboard users: keep the focused panel on screen */
        track.addEventListener("focusin", function (event) {
            if (!enabled) {
                return;
            }
            const panel = event.target.closest("[data-project]");
            if (panel) {
                scrollToPanel(panels.indexOf(panel), false);
            }
        });

        window.addEventListener("scroll", rafThrottle(update), { passive: true });
        window.addEventListener("resize", rafThrottle(measure));
        window.addEventListener("load", measure);
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(measure);
        }
        measure();
    }


    /* =========================================
       EDUCATION: carriage on the linear axis
       ========================================= */

    function initAxis() {

        const axis = $("[data-axis]");

        if (!axis) {
            return;
        }

        const machine = $(".axis-machine", axis);
        const rail = $(".axis-rail", axis);
        const carriage = $(".axis-carriage", axis);
        const readout = $("[data-axis-readout]", axis);
        const stations = $$(".station", axis);

        function update() {
            const vertical = getComputedStyle(machine).flexDirection === "column";
            const rect = axis.getBoundingClientRect();
            const vh = innerHeight;
            const p = reduceMotion() ? 1 : clamp((vh * 0.8 - rect.top) / (rect.height * 0.9 + vh * 0.25), 0, 1);
            const travel = vertical
                ? rail.clientHeight - carriage.offsetHeight
                : rail.clientWidth - carriage.offsetWidth;

            /* Parks at 80 %: the BEng is still in progress */
            const position = easeInOut(p) * Math.max(0, travel) * 0.8;

            axis.style.setProperty(vertical ? "--y" : "--x", position.toFixed(1) + "px");
            axis.style.setProperty(vertical ? "--x" : "--y", "0px");
            axis.style.setProperty("--screw", (position * 1.4).toFixed(1) + "px");
            axis.style.setProperty("--rot", (position * 2.4).toFixed(1) + "deg");

            const atDegree = p > 0.5;
            readout.textContent = atDegree ? "BEng" : "HND";
            stations[0].classList.toggle("is-current", !atDegree);
            stations[0].classList.toggle("is-passed", atDegree);
            stations[1].classList.toggle("is-current", atDegree);
        }

        window.addEventListener("scroll", rafThrottle(update), { passive: true });
        window.addEventListener("resize", rafThrottle(update));
        update();
    }


    /* =========================================
       CERTIFICATIONS: tilt + lightbox
       ========================================= */

    function initDeck(lightbox) {

        const deck = $("[data-deck]");

        if (!deck) {
            return;
        }

        const cards = $$(".cert-card", deck);
        const images = cards.map((card) => $("img", card));
        const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

        cards.forEach(function (card, i) {

            if (fine && !reduceMotion()) {
                card.addEventListener("pointermove", function (event) {
                    const r = card.getBoundingClientRect();
                    const px = (event.clientX - r.left) / r.width;
                    const py = (event.clientY - r.top) / r.height;
                    card.style.setProperty("--ry", ((px - 0.5) * 16).toFixed(2) + "deg");
                    card.style.setProperty("--rx", ((0.5 - py) * 12).toFixed(2) + "deg");
                    card.style.setProperty("--gx", (px * 100).toFixed(1) + "%");
                    card.style.setProperty("--gy", (py * 100).toFixed(1) + "%");
                    card.classList.add("is-tilting");
                });

                card.addEventListener("pointerleave", function () {
                    card.classList.remove("is-tilting");
                    card.style.setProperty("--rx", "0deg");
                    card.style.setProperty("--ry", "0deg");
                });
            }

            card.addEventListener("click", function () {
                const items = cards.map((c, j) => ({
                    src: images[j].currentSrc || images[j].src,
                    alt: images[j].alt,
                    caption: c.getAttribute("data-caption") || "",
                    w: images[j].naturalWidth || Number(images[j].getAttribute("width")),
                    h: images[j].naturalHeight || Number(images[j].getAttribute("height"))
                }));
                lightbox.open(items, i, {
                    origin: images[i],
                    focusTarget: (last) => cards[last]
                });
            });
        });
    }


    /* =========================================
       CYBERSPACE: live world map
       Dot-matrix land from simplified continent
       outlines, arcs from the Innovar node to each
       organisation, simulated threat pings + log.
       Cards and modules with data-node light up
       their node (and the other way round).
       ========================================= */

    /* Simplified outlines [lon, lat]; stylised, not survey-grade */
    const LAND = [
        /* North America */
        [[-168, 66], [-162, 70], [-156, 71], [-140, 70], [-128, 70], [-115, 68], [-95, 72], [-85, 70], [-80, 63], [-90, 57], [-82, 52], [-78, 58], [-70, 60], [-64, 60], [-56, 52], [-60, 47], [-66, 44], [-70, 42], [-76, 38], [-76, 35], [-81, 31], [-80, 25], [-82, 27], [-84, 30], [-90, 29], [-97, 27], [-97, 22], [-92, 18], [-87, 21], [-88, 16], [-83, 10], [-79, 9], [-80, 7], [-86, 12], [-92, 14], [-105, 20], [-110, 24], [-112, 30], [-114, 30], [-110, 23], [-117, 32], [-120, 34], [-124, 40], [-124, 47], [-130, 54], [-140, 60], [-150, 61], [-158, 57], [-165, 55], [-160, 59], [-166, 62]],
        /* Greenland */
        [[-73, 78], [-60, 82], [-35, 83], [-20, 80], [-20, 72], [-25, 68], [-40, 65], [-45, 60], [-52, 64], [-55, 70], [-60, 76]],
        /* South America */
        [[-80, 8], [-72, 12], [-62, 10], [-52, 5], [-50, 0], [-44, -2], [-35, -6], [-35, -10], [-39, -15], [-40, -22], [-48, -26], [-53, -34], [-58, -38], [-62, -40], [-65, -45], [-68, -50], [-69, -55], [-74, -52], [-73, -45], [-73, -37], [-71, -30], [-70, -18], [-76, -14], [-81, -6], [-80, -1], [-78, 2], [-77, 7]],
        /* Eurasia */
        [[-10, 36], [-9, 43], [-2, 44], [-4, 48], [2, 51], [5, 53], [8, 54], [10, 57], [5, 58], [5, 62], [12, 66], [20, 70], [28, 71], [40, 68], [44, 66], [55, 69], [68, 70], [70, 73], [80, 73], [95, 76], [105, 78], [115, 74], [130, 72], [140, 72], [160, 70], [170, 70], [180, 68], [180, 65], [172, 64], [163, 60], [160, 54], [156, 51], [155, 57], [143, 59], [137, 54], [140, 48], [135, 43], [130, 42], [129, 35], [126, 37], [125, 40], [121, 40], [118, 38], [122, 37], [120, 32], [122, 30], [117, 23], [110, 21], [108, 17], [109, 12], [105, 9], [103, 10], [100, 13], [99, 8], [104, 1], [101, 3], [98, 8], [98, 16], [94, 17], [92, 22], [88, 22], [86, 20], [80, 15], [80, 10], [77, 8], [73, 17], [72, 21], [67, 24], [62, 25], [57, 26], [56, 24], [59, 22], [55, 17], [52, 16], [45, 13], [43, 13], [39, 21], [35, 28], [34, 31], [36, 36], [30, 36], [27, 37], [26, 40], [23, 40], [23, 36], [20, 40], [19, 42], [13, 45], [18, 40], [16, 38], [12, 41], [10, 44], [7, 44], [3, 43], [3, 42], [0, 39], [-1, 37], [-6, 36]],
        /* Africa */
        [[-17, 21], [-16, 28], [-10, 30], [-6, 36], [3, 37], [10, 37], [11, 33], [20, 31], [25, 32], [32, 31], [34, 28], [37, 21], [39, 16], [43, 12], [51, 12], [48, 5], [42, -1], [40, -10], [40, -16], [35, -24], [33, -26], [28, -33], [20, -35], [18, -32], [15, -27], [12, -18], [13, -12], [9, -1], [9, 4], [4, 6], [-3, 5], [-8, 4], [-13, 8], [-17, 14]],
        [[44, -16], [50, -15], [50, -22], [47, -25], [44, -22]],
        /* Australia, NZ */
        [[114, -22], [122, -18], [129, -15], [136, -12], [137, -16], [141, -11], [146, -19], [153, -25], [153, -30], [150, -37], [144, -38], [138, -35], [132, -32], [124, -34], [115, -34], [113, -26]],
        [[173, -35], [178, -38], [175, -41], [172, -44], [167, -46], [171, -41]],
        /* British Isles, Iceland, Japan */
        [[-6, 50], [1, 51], [2, 53], [-2, 56], [-2, 58], [-5, 58], [-6, 56], [-3, 54], [-5, 52]],
        [[-10, 52], [-6, 52], [-6, 55], [-10, 54]],
        [[-24, 64], [-14, 64], [-14, 66], [-22, 66]],
        [[130, 31], [135, 34], [140, 35], [142, 40], [141, 45], [145, 44], [141, 41], [140, 37], [136, 36], [131, 34]],
        /* Maritime SE Asia */
        [[95, 5], [98, 4], [104, -2], [106, -6], [102, -4], [96, 2]],
        [[105, -6], [114, -7], [114, -8.5], [106, -7.5]],
        [[109, 1], [111, -3], [116, -4], [119, 1], [117, 7], [113, 3]],
        [[131, -1], [141, -3], [150, -10], [143, -9], [138, -8], [132, -4]],
        [[120, 18], [122, 18], [126, 7], [122, 7]],
        /* Sri Lanka */
        [[79.7, 9.8], [81.9, 7.5], [81.2, 6], [80, 6]]
    ];

    const MAP_NODES = [
        { id: "innovar", label: "INNOVAR · OT SEC", lon: 79.9, lat: 6.9, tone: "home" },
        { id: "fortinet", label: "FORTINET", lon: -122.0, lat: 37.4, tone: "org" },
        { id: "nozomi", label: "NOZOMI NETWORKS", lon: 8.9, lat: 45.9, tone: "org" },
        { id: "mathworks", label: "MATHWORKS", lon: -71.3, lat: 42.3, tone: "org", below: true },
        { id: "ljmu", label: "LJMU", lon: -3.0, lat: 53.4, tone: "edu", left: true }
    ];

    const LOG_LINES = [
        ["ok", "passive asset discovery · segment L2 · 14 assets"],
        ["ok", "PLC-04 fingerprinted · Modbus/TCP"],
        ["warn", "unexpected write request · HMI-02 → PLC-04"],
        ["block", "session dropped by policy · zone L3 → L1"],
        ["ok", "baseline learned · SCADA historian"],
        ["info", "firmware inventory updated · 3 controllers"],
        ["warn", "anomaly score 0.81 · DNP3 burst"],
        ["ok", "segmentation check passed · IT / OT boundary"],
        ["block", "scan from external host blocked"],
        ["info", "vulnerability feed synced · 2 advisories"]
    ];

    function pointInPolygon(x, y, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const xi = poly[i][0], yi = poly[i][1];
            const xj = poly[j][0], yj = poly[j][1];
            if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
                inside = !inside;
            }
        }
        return inside;
    }

    function initNetMap() {

        const map = $("[data-netmap]");

        if (!map) {
            return;
        }

        const NS = "http://www.w3.org/2000/svg";
        const svg = $(".netmap-svg", map);
        const VW = 1000;
        const VH = 400;
        const LAT_TOP = 84;
        const LAT_BOTTOM = -60;
        const px = (lon) => ((lon + 180) / 360) * VW;
        const py = (lat) => ((LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)) * VH;
        const el = (name, attrs, parent) => {
            const node = document.createElementNS(NS, name);
            Object.keys(attrs).forEach((k) => node.setAttribute(k, attrs[k]));
            if (parent) { parent.appendChild(node); }
            return node;
        };

        /* Graticule */
        const grid = $(".netmap-grid", svg);
        for (let lon = -150; lon <= 150; lon += 30) {
            el("line", { x1: px(lon), y1: 0, x2: px(lon), y2: VH }, grid);
        }
        for (let lat = -60; lat <= 80; lat += 20) {
            el("line", { x1: 0, y1: py(lat).toFixed(1), x2: VW, y2: py(lat).toFixed(1) }, grid);
        }

        /* Land as one path of zero-length round-capped segments (= dots) */
        const STEP = 2.4;
        const land = [];
        let d = "";
        for (let lat = LAT_TOP - STEP / 2; lat > LAT_BOTTOM; lat -= STEP) {
            for (let lon = -180 + STEP / 2; lon < 180; lon += STEP) {
                if (LAND.some((poly) => pointInPolygon(lon, lat, poly))) {
                    const x = px(lon).toFixed(1);
                    const y = py(lat).toFixed(1);
                    d += "M" + x + " " + y + "h0";
                    land.push([lon, lat]);
                }
            }
        }
        $(".netmap-land", svg).setAttribute("d", d);

        /* Nodes + arcs */
        const arcsGroup = $(".netmap-arcs", svg);
        const nodesGroup = $(".netmap-nodes", svg);
        const home = MAP_NODES[0];
        const hx = px(home.lon);
        const hy = py(home.lat);
        const nodeEls = {};

        function arcPath(x1, y1, x2, y2, lift) {
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const dist = Math.hypot(x2 - x1, y2 - y1);
            return "M" + x1.toFixed(1) + " " + y1.toFixed(1) +
                " Q" + mx.toFixed(1) + " " + (my - dist * (lift || 0.32)).toFixed(1) +
                " " + x2.toFixed(1) + " " + y2.toFixed(1);
        }

        MAP_NODES.forEach(function (node, i) {
            const x = px(node.lon);
            const y = py(node.lat);
            const parts = {};

            if (node.tone !== "home") {
                parts.arc = el("path", { d: arcPath(hx, hy, x, y), class: "nm-arc nm-" + node.tone }, arcsGroup);
                parts.flow = el("path", { d: arcPath(hx, hy, x, y), class: "nm-flow nm-" + node.tone }, arcsGroup);
                parts.flow.style.animationDelay = (-i * 0.7).toFixed(1) + "s";
            }

            const g = el("g", { class: "nm-node nm-" + node.tone, transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ")" }, nodesGroup);
            el("circle", { r: 16, class: "nm-halo" }, g);
            el("circle", { r: 9, class: "nm-ring" }, g);
            el("circle", { r: 4, class: "nm-core" }, g);
            const flip = node.left || x > VW * 0.82;
            const ly = node.tone === "home" || node.below ? 26 : -12;
            const label = el("text", { x: flip ? -14 : 14, y: ly, class: "nm-label", "text-anchor": flip ? "end" : "start" }, g);
            label.textContent = node.label;
            parts.g = g;
            nodeEls[node.id] = parts;
        });

        /* Linking: legend buttons, cards, modules ↔ nodes */
        const legendButtons = $$(".netmap-legend button", map);
        const linked = $$("[data-node]").filter((e) => !e.closest(".netmap-legend"));
        let pinned = null;

        function highlight(id) {
            Object.keys(nodeEls).forEach(function (key) {
                const on = key === id || (id && key === "innovar");
                const parts = nodeEls[key];
                parts.g.classList.toggle("is-hot", on);
                if (parts.arc) {
                    parts.arc.classList.toggle("is-hot", key === id);
                    parts.flow.classList.toggle("is-hot", key === id);
                }
            });
            svg.classList.toggle("has-focus", !!id);
            legendButtons.forEach((b) => b.classList.toggle("is-hot", b.dataset.node === id));
            linked.forEach((e) => e.classList.toggle("is-linked", !!id && e.dataset.node === id));
        }

        legendButtons.forEach(function (button) {
            button.setAttribute("aria-pressed", "false");
            button.addEventListener("click", function () {
                pinned = pinned === button.dataset.node ? null : button.dataset.node;
                legendButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.node === pinned)));
                highlight(pinned);
            });
            button.addEventListener("pointerenter", () => highlight(button.dataset.node));
            button.addEventListener("pointerleave", () => highlight(pinned));
        });

        linked.forEach(function (item) {
            const on = () => highlight(item.dataset.node);
            const off = () => highlight(pinned);
            item.addEventListener("pointerenter", on);
            item.addEventListener("pointerleave", off);
            item.addEventListener("focusin", on);
            item.addEventListener("focusout", off);
        });

        /* Clock */
        const clock = $("[data-clock]", map);
        const tick = function () {
            if (clock) {
                clock.textContent = new Date().toISOString().slice(11, 19);
            }
        };
        tick();
        setInterval(tick, 1000);

        /* Log ticker + threat pings (motion only) */
        const log = $("[data-log]", map);
        const pings = $(".netmap-pings", svg);
        let lineIndex = 0;

        function addLog() {
            const entry = LOG_LINES[lineIndex % LOG_LINES.length];
            lineIndex += 1;
            const li = document.createElement("li");
            li.className = "log-" + entry[0];
            li.innerHTML = "<time>" + new Date().toISOString().slice(11, 19) + "</time><b>" + entry[0] + "</b>";
            li.appendChild(document.createTextNode(entry[1]));
            log.prepend(li);
            while (log.children.length > 4) {
                log.lastElementChild.remove();
            }
            if (entry[0] === "block" || entry[0] === "warn") {
                ping(entry[0]);
            }
        }

        function ping(kind) {
            const src = land[Math.floor(Math.random() * land.length)];
            const x = px(src[0]);
            const y = py(src[1]);
            const g = el("g", { class: "nm-ping nm-ping-" + kind }, pings);
            el("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: 3, class: "nm-ping-dot" }, g);
            el("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: 3, class: "nm-ping-wave" }, g);
            el("path", { d: arcPath(x, y, hx, hy, 0.22), class: "nm-ping-trace" }, g);
            if (kind === "block") {
                nodeEls.innovar.g.classList.remove("is-shield");
                void nodeEls.innovar.g.getBBox();
                nodeEls.innovar.g.classList.add("is-shield");
            }
            setTimeout(() => g.remove(), 2600);
        }

        if (reduceMotion()) {
            for (let i = 0; i < 4; i++) {
                addLog();
            }
            $$(".nm-ping", pings).forEach((p) => p.remove());
            return;
        }

        let timer = 0;
        const run = function (on) {
            clearInterval(timer);
            if (on) {
                timer = setInterval(addLog, 1900);
            }
        };
        addLog();
        addLog();

        if ("IntersectionObserver" in window) {
            new IntersectionObserver(function (entries) {
                run(entries[0].isIntersecting);
            }).observe(map);
        } else {
            run(true);
        }
    }


    /* =========================================
       ZONE SYNC: the page accent follows the
       discipline in view (mechatronics ↔ cyber)
       ========================================= */

    function initZones() {
        const cyber = $("[data-cyber]");
        if (!cyber) {
            return;
        }
        const update = function () {
            const r = cyber.getBoundingClientRect();
            const inCyber = r.top < innerHeight * 0.45 && r.bottom > innerHeight * 0.45;
            root.dataset.zone = inCyber ? "cyber" : "mech";
        };
        window.addEventListener("scroll", rafThrottle(update), { passive: true });
        window.addEventListener("resize", rafThrottle(update));
        update();
    }


    /* =========================================
       SINGLE IMAGE (profile photo)
       ========================================= */

    function initSingleImages(lightbox) {
        $$("[data-lightbox-single]").forEach(function (button) {
            button.addEventListener("click", function () {
                const img = $("img", button);
                lightbox.open([{
                    src: button.getAttribute("data-src") || (img && img.src),
                    alt: "Portrait of Jonathan Bernard",
                    caption: button.getAttribute("data-caption") || "",
                    w: img ? img.naturalWidth : 0,
                    h: img ? img.naturalHeight : 0
                }], 0, {
                    origin: img,
                    focusTarget: () => button
                });
            });
        });
    }


    /* =========================================
       COPY EMAIL
       ========================================= */

    function legacyCopy(text) {
        const field = document.createElement("textarea");
        field.value = text;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.top = "0";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        let copied = false;
        try {
            copied = document.execCommand("copy");
        } catch (error) {
            copied = false;
        }
        field.remove();
        return copied;
    }

    function initCopy() {
        $$("[data-copy]").forEach(function (button) {
            const label = $(".copy-label", button);
            let timer = 0;
            button.addEventListener("click", async function () {
                const text = button.getAttribute("data-copy");
                let copied = false;
                try {
                    if (navigator.clipboard && window.isSecureContext) {
                        await navigator.clipboard.writeText(text);
                        copied = true;
                    }
                } catch (error) {
                    copied = false;
                }
                if (!copied) {
                    copied = legacyCopy(text);
                }
                button.classList.toggle("is-copied", copied);
                if (label) {
                    label.textContent = copied ? "Copied" : "Copy failed";
                }
                announce(copied ? "Email address copied" : "Copy failed. Select the address to copy it.");
                clearTimeout(timer);
                timer = setTimeout(function () {
                    button.classList.remove("is-copied");
                    if (label) {
                        label.textContent = "Copy";
                    }
                }, 2200);
            });
        });
    }


    /* =========================================
       TARGET-LOCK CURSOR
       ========================================= */

    function initCursor() {

        const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
        const cursor = $(".cursor");

        if (!cursor || !finePointer || reduceMotion()) {
            return;
        }

        const ring = $(".cursor-ring", cursor);
        const dot = $(".cursor-dot", cursor);
        let mx = -100;
        let my = -100;
        let rx = -100;
        let ry = -100;
        let rw = 36;
        let rh = 36;
        let target = null;
        let seen = false;

        root.classList.add("has-cursor");
        cursor.classList.add("is-hidden");

        window.addEventListener("pointermove", function (event) {
            if (event.pointerType !== "mouse") {
                return;
            }
            mx = event.clientX;
            my = event.clientY;
            if (!seen) {
                rx = mx;
                ry = my;
                seen = true;
            }
            cursor.classList.remove("is-hidden");
        }, { passive: true });

        document.documentElement.addEventListener("mouseleave", () => cursor.classList.add("is-hidden"));

        document.addEventListener("pointerover", function (event) {
            const t = event.target.closest && event.target.closest("a, button, [role='button']");
            target = t && !t.closest(".site-nav.is-hidden") ? t : null;
            cursor.classList.toggle("is-locked", !!target);
        });

        function frame() {
            let gx = mx;
            let gy = my;
            let gw = 36;
            let gh = 36;
            if (target && document.contains(target)) {
                const r = target.getBoundingClientRect();
                gx = r.left + r.width / 2;
                gy = r.top + r.height / 2;
                gw = Math.min(r.width + 14, 520);
                gh = Math.min(r.height + 14, 360);
            }
            rx += (gx - rx) * 0.22;
            ry += (gy - ry) * 0.22;
            rw += (gw - rw) * 0.22;
            rh += (gh - rh) * 0.22;
            dot.style.transform = "translate(" + mx + "px, " + my + "px)";
            ring.style.width = rw.toFixed(1) + "px";
            ring.style.height = rh.toFixed(1) + "px";
            ring.style.transform = "translate(" + (rx - rw / 2).toFixed(1) + "px, " + (ry - rh / 2).toFixed(1) + "px)";
            requestAnimationFrame(frame);
        }

        requestAnimationFrame(frame);
    }


    /* =========================================
       FOOTER YEAR
       ========================================= */

    function initYear() {
        const year = String(new Date().getFullYear());
        $$("[data-year]").forEach((element) => { element.textContent = year; });
    }


    /* =========================================
       BOOT
       ========================================= */

    safely("header", initHeader);
    safely("reveal", initReveal);

    const lightbox = safely("lightbox", createLightbox) || {
        open: function (items, index) {
            window.open(items[index].src, "_blank", "noopener");
        }
    };

    safely("projects", () => initProjects(lightbox));
    safely("axis", initAxis);
    safely("deck", () => initDeck(lightbox));
    safely("network map", initNetMap);
    safely("zones", initZones);
    safely("single images", () => initSingleImages(lightbox));
    safely("copy", initCopy);
    safely("cursor", initCursor);
    safely("year", initYear);

})();
