(function () {
    "use strict";

    const hasCef = typeof window.cef !== "undefined";
    const $ = (id) => document.getElementById(id);

    function fmtNum(n) {
        const v = Number(n) || 0;
        return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    }

    function pad2(n) {
        return String(Number(n) || 0).padStart(2, "0");
    }

    function emitToServer(eventName, ...args) {
        if (hasCef && typeof window.cef.emit === "function") {
            window.cef.emit(eventName, ...args);
        } else {
            console.log("[CEF preview emit]", eventName, args);
        }
    }

    function setFocus(state) {
        if (hasCef && typeof window.cef.set_focus === "function") {
            window.cef.set_focus(Boolean(state));
        }
    }

    // ==================== TOASTS ====================
    function pushToast(type, title, message) {
        const container = $("toast-container");
        const el = document.createElement("div");
        el.className = "toast " + (type || "info");

        const t = document.createElement("div");
        t.className = "toast-title";
        t.textContent = title || "SixSeven RP";

        const m = document.createElement("div");
        m.className = "toast-msg";
        m.textContent = message || "";

        el.appendChild(t);
        el.appendChild(m);
        container.appendChild(el);

        setTimeout(() => {
            el.style.transition = "opacity 0.25s ease, transform 0.25s ease";
            el.style.opacity = "0";
            el.style.transform = "translateY(-8px)";
            setTimeout(() => el.remove(), 260);
        }, 4200);
    }

    // ==================== HUD ====================
    let lastCashVal = null;
    let cashDeltaTimer = null;

    function setHudVisible(visible) {
        $("hud").classList.toggle("hidden", !visible);
    }

    function showCashDelta(diff) {
        const el = $("hud-cash-delta");
        if (!el || !diff) return;
        if (cashDeltaTimer) clearTimeout(cashDeltaTimer);
        el.className = "cash-delta " + (diff > 0 ? "pos" : "neg");
        el.textContent = (diff > 0 ? "+$" : "-$") + fmtNum(Math.abs(diff));
        // Restart animation cleanly
        void el.offsetWidth;
        cashDeltaTimer = setTimeout(() => {
            el.classList.add("hidden");
        }, 2400);
    }

    function updateHud(id, online, maxPlayers, cash, bank, hp, arm, hunger, wanted, level, hour, minute, donate) {
        $("hud-id").textContent = id;
        $("hud-online").textContent = `${online}/${maxPlayers}`;
        $("hud-level").textContent = level;
        $("hud-time").textContent = `${pad2(hour)}:${pad2(minute)}`;

        const cashNum = Number(cash) || 0;
        if (lastCashVal !== null && cashNum !== lastCashVal) {
            showCashDelta(cashNum - lastCashVal);
        }
        lastCashVal = cashNum;

        $("hud-cash").textContent = fmtNum(cashNum);
        $("hud-bank").textContent = "$" + fmtNum(bank);
        $("hud-donate").textContent = fmtNum(donate) + " ₽";

        const hpClamped = Math.max(0, Math.min(100, Number(hp) || 0));
        const armClamped = Math.max(0, Math.min(100, Number(arm) || 0));
        const hunClamped = Math.max(0, Math.min(100, Number(hunger) || 0));

        $("hud-hp-bar").style.width = hpClamped + "%";
        $("hud-hp-val").textContent = hpClamped;

        $("hud-arm-row").classList.toggle("hidden", armClamped <= 0);
        $("hud-arm-bar").style.width = armClamped + "%";
        $("hud-arm-val").textContent = armClamped;

        $("hud-hunger-bar").style.width = hunClamped + "%";
        $("hud-hunger-val").textContent = hunClamped;

        const wCount = Math.max(0, Math.min(6, Number(wanted) || 0));
        const wantedEl = $("hud-wanted");
        if (wCount > 0) {
            wantedEl.classList.remove("hidden");
            wantedEl.innerHTML = "";
            for (let i = 0; i < wCount; i++) {
                const s = document.createElement("span");
                s.className = "wanted-star";
                s.textContent = "★";
                wantedEl.appendChild(s);
            }
        } else {
            wantedEl.classList.add("hidden");
        }
    }

    // ==================== SPEEDOMETER (ADAPTIVE 120/200/280/320 KM/H) ====================
    // 240-deg arc: r=88 -> circumference*240/360 = 2*pi*88*(2/3) = 368.61
    const ARC_LEN = 368.6;
    const DIAL_CX = 120;
    const DIAL_CY = 114;
    const DIAL_R  = 88;
    const START_DEG = 150; // bottom-left
    const SWEEP_DEG = 240; // clockwise to 390deg (bottom-right)

    let currentScale = 0;
    let currentRealMax = 0;
    let targetSpeed = 0;
    let displaySpeed = 0;
    let speedoVisible = false;
    let speedoEngine = 0;
    let speedoRafId = null;

    function buildSpeedoTicks(maxSpd) {
        if (currentScale === maxSpd) return;
        currentScale = maxSpd;
        const g = $("speedo-ticks");
        if (!g) return;
        const svgNS = "http://www.w3.org/2000/svg";
        while (g.firstChild) g.removeChild(g.firstChild);

        let step = 40;
        if (maxSpd <= 120) step = 20;      // 0..120 (7 ticks)
        else if (maxSpd <= 200) step = 25; // 0..200 (9 ticks)
        else step = 40;                    // 0..280 (8 ticks) / 0..320 (9 ticks)

        const majorCount = Math.round(maxSpd / step);
        const totalSub = majorCount * 2;
        for (let i = 0; i <= totalSub; i++) {
            const val = (i / totalSub) * maxSpd;
            const frac = val / maxSpd;
            const deg = START_DEG + frac * SWEEP_DEG;
            const rad = (deg * Math.PI) / 180;
            const isMajor = (i % 2 === 0);
            const isRed = frac >= 0.80;

            const rOuter = DIAL_R - 8;
            const rInner = isMajor ? (DIAL_R - 17) : (DIAL_R - 13);
            const x1 = DIAL_CX + Math.cos(rad) * rOuter;
            const y1 = DIAL_CY + Math.sin(rad) * rOuter;
            const x2 = DIAL_CX + Math.cos(rad) * rInner;
            const y2 = DIAL_CY + Math.sin(rad) * rInner;

            const line = document.createElementNS(svgNS, "line");
            line.setAttribute("x1", x1.toFixed(1));
            line.setAttribute("y1", y1.toFixed(1));
            line.setAttribute("x2", x2.toFixed(1));
            line.setAttribute("y2", y2.toFixed(1));
            line.setAttribute("class", isMajor ? ("speedo-tick-major" + (isRed ? " red" : "")) : "speedo-tick-minor");
            g.appendChild(line);

            if (isMajor) {
                const rLbl = DIAL_R - 27;
                const lx = DIAL_CX + Math.cos(rad) * rLbl;
                const ly = DIAL_CY + Math.sin(rad) * rLbl;
                const txt = document.createElementNS(svgNS, "text");
                txt.setAttribute("x", lx.toFixed(1));
                txt.setAttribute("y", ly.toFixed(1));
                txt.setAttribute("class", "speedo-tick-label" + (isRed ? " red" : ""));
                txt.textContent = String(Math.round(val));
                g.appendChild(txt);
            }
        }
    }

    function computeGear(spd, maxSpd, engineOn) {
        if (!engineOn) return "P";
        if (spd < 2) return "N";
        const r = spd / Math.max(120, maxSpd);
        if (r < 0.18) return "1";
        if (r < 0.36) return "2";
        if (r < 0.56) return "3";
        if (r < 0.76) return "4";
        if (maxSpd >= 280 && r >= 0.90) return "6";
        return "5";
    }

    function renderSpeedoFrame() {
        const diff = targetSpeed - displaySpeed;
        if (Math.abs(diff) < 0.35) {
            displaySpeed = targetSpeed;
        } else {
            displaySpeed += diff * 0.28;
        }

        const scale = currentScale || 280;
        const realMax = currentRealMax || scale;
        const spdInt = Math.max(0, Math.round(displaySpeed));
        const ratio = Math.min(1, displaySpeed / scale);
        const isRed = (displaySpeed / realMax) >= 0.85 || ratio >= 0.80;

        const digits = $("speedo-speed");
        digits.textContent = spdInt;
        digits.classList.toggle("redline", isRed);

        $("speedo-arc").style.strokeDashoffset = (ARC_LEN * (1 - ratio)).toFixed(1);

        const gearEl = $("speedo-gear");
        if (gearEl) {
            gearEl.textContent = computeGear(spdInt, realMax, speedoEngine);
            gearEl.classList.toggle("redline", isRed && speedoEngine);
        }

        if (speedoVisible && Math.abs(targetSpeed - displaySpeed) >= 0.35) {
            speedoRafId = requestAnimationFrame(renderSpeedoFrame);
        } else {
            speedoRafId = null;
        }
    }

    function setSpeedoVisible(visible) {
        speedoVisible = Boolean(visible);
        $("speedo").classList.toggle("hidden", !speedoVisible);
        if (!speedoVisible) {
            targetSpeed = 0;
            displaySpeed = 0;
            if (speedoRafId) {
                cancelAnimationFrame(speedoRafId);
                speedoRafId = null;
            }
        }
    }

    function updateSpeedo(speed, fuel, maxFuel, engine, lights, locked, belt, hpPct, vehName, maxScale, realMax) {
        const spd = Math.max(0, Number(speed) || 0);
        const scale = Math.max(120, Number(maxScale) || (spd > 260 ? 320 : 280));
        const actualMax = Math.max(0, Math.round(Number(realMax) || 0));
        currentRealMax = actualMax > 0 ? actualMax : scale;
        buildSpeedoTicks(scale);

        const tag = $("speedo-scale-tag");
        if (tag) tag.textContent = currentRealMax + " MAX";

        targetSpeed = spd;
        speedoEngine = Number(engine) ? 1 : 0;
        if (!speedoRafId) {
            speedoRafId = requestAnimationFrame(renderSpeedoFrame);
        }

        $("speedo-vehname").textContent = vehName || "Transport";
        $("speedo-hp").textContent = Math.max(0, Math.min(100, Number(hpPct) || 0)) + "%";

        const fuelVal = Math.max(0, Number(fuel) || 0);
        const fuelMax = Math.max(1, Number(maxFuel) || 200);
        const fuelPct = Math.max(0, Math.min(100, (fuelVal / fuelMax) * 100));
        const fuelBar = $("speedo-fuel-bar");
        fuelBar.style.width = fuelPct.toFixed(1) + "%";
        fuelBar.classList.toggle("low", fuelVal < 40);
        $("speedo-fuel-val").textContent = fuelVal + " л";

        $("ind-engine").className = "ind-pill" + (speedoEngine ? " on-cyan" : "");
        $("ind-lights").className = "ind-pill" + (Number(lights) ? " on-gold" : "");
        $("ind-lock").className = "ind-pill" + (Number(locked) ? " on-red" : " on-green");
        $("ind-belt").className = "ind-pill" + (Number(belt) ? " on-green" : " on-red");
    }

    // ==================== MENU /mm ====================
    let menuOpen = false;

    function switchTab(tabIdx) {
        const idx = String(Number(tabIdx) || 0);
        document.querySelectorAll(".nav-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.tab === idx);
        });
        document.querySelectorAll(".tab-panel").forEach((p) => {
            p.classList.toggle("active", p.dataset.panel === idx);
        });
    }

    function openMenu(tabIdx) {
        menuOpen = true;
        switchTab(tabIdx || 0);
        $("menu-backdrop").classList.remove("hidden");
    }

    function closeMenu(notifyServer) {
        if (!menuOpen && $("menu-backdrop").classList.contains("hidden")) return;
        menuOpen = false;
        $("menu-backdrop").classList.add("hidden");
        setFocus(false);
        if (notifyServer) {
            emitToServer("cef:menu_close");
        }
    }

    function setLicenseCard(id, has) {
        const el = $(id);
        const active = Boolean(Number(has));
        el.classList.toggle("has", active);
        el.querySelector(".lic-state").textContent = active ? "Есть" : "Нет";
    }

    function setToggleBtn(id, enabled) {
        const btn = $(id);
        const on = Boolean(Number(enabled));
        btn.classList.toggle("on", on);
        btn.textContent = on ? "ВКЛ" : "ВЫКЛ";
    }

    function updateMenuProfile(name, id, lvl, exp, expNeed, cash, bank, donate, phone, warns, zakon, narko, wanted, rank) {
        $("m-name").textContent = name || "Player";
        $("m-id-pill").textContent = "ID " + id;
        $("m-lvl").textContent = lvl;
        $("m-exp-text").textContent = `${exp} / ${expNeed} EXP`;
        const expPct = Math.max(0, Math.min(100, (Number(exp) / Math.max(1, Number(expNeed))) * 100));
        $("m-exp-bar").style.width = expPct.toFixed(1) + "%";

        $("m-cash").textContent = "$" + fmtNum(cash);
        $("m-bank").textContent = "$" + fmtNum(bank);
        $("m-donate").textContent = fmtNum(donate) + " ₽";
        $("m-donate-big").textContent = fmtNum(donate) + " ₽";

        $("m-phone").textContent = phone || "Нет";
        $("m-warns").textContent = `${warns} / 3`;
        $("m-zakon").textContent = zakon;
        $("m-narko").textContent = narko;
        $("m-wanted").textContent = `${wanted} / 6`;
        $("m-rank").textContent = rank;
    }

    function updateMenuDetails(org, job, status, sex, house, biz, regDate, drugs, mats, keys, phoneBook, directory) {
        $("m-org").textContent = org || "Гражданский";
        $("m-job").textContent = job || "Без работы";
        $("m-status-pill").textContent = status || "Игрок";
        $("m-sex").textContent = sex || "Мужской";
        $("m-house").textContent = house || "Нет";
        $("m-biz").textContent = biz || "Нет";
        $("m-regdate").textContent = regDate || "-";

        $("m-drugs").textContent = `${drugs} / 1000 гр.`;
        $("m-mats").textContent = `${mats} / 1000 шт.`;
        $("m-keys").textContent = `${keys} шт.`;
        $("m-phonebook").textContent = Number(phoneBook) ? "Есть" : "Нет";
        $("m-directory").textContent = Number(directory) ? "Есть" : "Нет";
    }

    function updateMenuLicenses(drive, fly, boat, gun, biz, hudOn, speedoOn, menuOn, hideGtaOn) {
        setLicenseCard("lic-drive", drive);
        setLicenseCard("lic-fly", fly);
        setLicenseCard("lic-boat", boat);
        setLicenseCard("lic-gun", gun);
        setLicenseCard("lic-biz", biz);
        setToggleBtn("tog-hud", hudOn);
        setToggleBtn("tog-speedo", speedoOn);
        setToggleBtn("tog-menu", menuOn);
        if (typeof hideGtaOn !== "undefined") {
            setToggleBtn("tog-gtahud", hideGtaOn);
        }
    }

    function updateMenuDonate(rub, totalSchet, vipLevel, hasAntiBh, warns, law, inOrg, gunFull, fightFull) {
        const balance = Math.max(0, Number(rub) || 0);
        const schet = Math.max(0, Number(totalSchet) || 0);
        const vip = Number(vipLevel) || 0;
        const antiBh = Boolean(Number(hasAntiBh));
        const warnCnt = Math.max(0, Number(warns) || 0);
        const lawVal = Number(law) || 0;
        const member = Boolean(Number(inOrg));
        const gunsMax = Boolean(Number(gunFull));
        const fightMax = Boolean(Number(fightFull));

        $("m-donate-big").textContent = fmtNum(balance) + " ₽";
        $("m-donate").textContent = fmtNum(balance) + " ₽";
        $("d-spent-total").textContent = "Всего вложено: $" + fmtNum(schet);
        $("d-exchange-preview").textContent = "$" + fmtNum(balance * 2000);
        $("d-btn-exchange").disabled = balance <= 0;

        const vipNames = ["НЕТ VIP", "BRONZE VIP", "SILVER VIP", "GOLD VIP"];
        const vipPill = $("d-vip-pill");
        vipPill.textContent = vipNames[Math.min(3, Math.max(0, vip))];
        vipPill.classList.toggle("active", vip > 0);
        for (let v = 1; v <= 3; v++) {
            const el = $("d-vip-" + v);
            if (el) el.classList.toggle("active", vip >= v);
        }

        // Featured: Anti-BHOP (30 rub)
        $("d-card-antibhop").classList.toggle("owned", antiBh);
        $("d-antibhop-badge").classList.toggle("hidden", !antiBh);
        const bhBtn = $("d-btn-antibhop");
        bhBtn.disabled = antiBh;
        bhBtn.classList.toggle("is-owned", antiBh);
        bhBtn.textContent = antiBh ? "КУПЛЕНО" : "30 ₽";

        // Gun skills (50 rub)
        $("d-card-gun").classList.toggle("owned", gunsMax);
        const gunBtn = $("d-btn-gun");
        gunBtn.disabled = gunsMax;
        gunBtn.classList.toggle("is-owned", gunsMax);
        gunBtn.textContent = gunsMax ? "100%" : "50 ₽";

        // Fight skills (50 rub)
        $("d-card-fight").classList.toggle("owned", fightMax);
        const fightBtn = $("d-btn-fight");
        fightBtn.disabled = fightMax;
        fightBtn.classList.toggle("is-owned", fightMax);
        fightBtn.textContent = fightMax ? "100%" : "50 ₽";

        // Respect (+10, 50 rub)
        const respBtn = $("d-btn-respect");
        respBtn.disabled = !member;
        respBtn.classList.toggle("is-muted", !member);
        respBtn.textContent = member ? "50 ₽" : "Нет орг.";

        // Law (100, 50 rub)
        const lawMax = lawVal >= 100;
        $("d-card-law").classList.toggle("owned", lawMax);
        const lawBtn = $("d-btn-law");
        lawBtn.disabled = lawMax;
        lawBtn.classList.toggle("is-owned", lawMax);
        lawBtn.textContent = lawMax ? "100/100" : "50 ₽";

        // Unwarn (100 rub)
        $("d-warn-sub").textContent = "Активных варнов: " + warnCnt + " / 3";
        const warnBtn = $("d-btn-unwarn");
        warnBtn.disabled = warnCnt <= 0;
        warnBtn.classList.toggle("is-muted", warnCnt <= 0);
        warnBtn.textContent = warnCnt > 0 ? "100 ₽" : "Нет";

        // Leave org (20 rub)
        const leaveBtn = $("d-btn-leave");
        leaveBtn.disabled = !member;
        leaveBtn.classList.toggle("is-muted", !member);
        leaveBtn.textContent = member ? "20 ₽" : "Нет орг.";
    }

    // ==================== DOM LISTENERS ====================
    document.querySelectorAll(".nav-btn").forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("btn-close-x").addEventListener("click", () => closeMenu(true));
    $("btn-close-menu").addEventListener("click", () => closeMenu(true));
    $("btn-classic-mm").addEventListener("click", () => {
        closeMenu(false);
        emitToServer("cef:menu_action", "classic_mm");
    });

    document.querySelectorAll("[data-action]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const act = btn.dataset.action;
            emitToServer("cef:menu_action", act);
        });
    });

    document.querySelectorAll("[data-donate-buy]").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (btn.disabled) return;
            const item = btn.dataset.donateBuy;
            emitToServer("cef:donate_buy", item);
            if (!hasCef && item === "antibhop") {
                updateMenuDonate(320, 1200000, 1, 1, 0, 85, 1, 0, 0);
                pushToast("success", "Анти-БХОП куплен!", "Падения при прыжке отключены навсегда (-30 ₽).");
            }
        });
    });

    document.querySelectorAll("[data-toggle]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const key = btn.dataset.toggle;
            emitToServer("cef:toggle", key);
            if (!hasCef) {
                const next = !btn.classList.contains("on");
                setToggleBtn(btn.id, next ? 1 : 0);
                if (key === "hud") setHudVisible(next);
                if (key === "speedo") setSpeedoVisible(next);
            }
        });
    });

    const reportInput = $("report-input");
    reportInput.addEventListener("input", () => {
        $("report-count").textContent = `${reportInput.value.length} / 160`;
    });

    $("btn-send-report").addEventListener("click", () => {
        const text = reportInput.value.trim();
        if (text.length < 3) {
            pushToast("error", "Репорт", "Введите сообщение длиннее 3 символов.");
            return;
        }
        emitToServer("cef:report", text);
        reportInput.value = "";
        $("report-count").textContent = "0 / 160";
        if (!hasCef) {
            pushToast("success", "Репорт отправлен", "Администрация получила ваше сообщение.");
        }
    });

    window.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && menuOpen) {
            e.preventDefault();
            closeMenu(true);
        }
    });

    // ==================== SAMP-CEF EVENT BRIDGE ====================
    if (hasCef) {
        window.cef.on("hud:visible", (vis) => setHudVisible(Boolean(Number(vis))));
        window.cef.on("hud:update", (id, online, maxP, cash, bank, hp, arm, hunger, wanted, lvl, hh, mm, donate) => {
            updateHud(id, online, maxP, cash, bank, hp, arm, hunger, wanted, lvl, hh, mm, donate);
        });

        window.cef.on("speedo:visible", (vis) => setSpeedoVisible(Boolean(Number(vis))));
        window.cef.on("speedo:update", (spd, fuel, maxFuel, eng, lgt, lock, belt, hpPct, vehName, maxScale, realMax) => {
            updateSpeedo(spd, fuel, maxFuel, eng, lgt, lock, belt, hpPct, vehName, maxScale, realMax);
        });

        window.cef.on("menu:profile", (name, id, lvl, exp, expNeed, cash, bank, donate, phone, warns, zakon, narko, wanted, rank) => {
            updateMenuProfile(name, id, lvl, exp, expNeed, cash, bank, donate, phone, warns, zakon, narko, wanted, rank);
        });
        window.cef.on("menu:details", (org, job, status, sex, house, biz, regDate, drugs, mats, keys, pb, dir) => {
            updateMenuDetails(org, job, status, sex, house, biz, regDate, drugs, mats, keys, pb, dir);
        });
        window.cef.on("menu:licenses", (drive, fly, boat, gun, biz, hudOn, speedoOn, menuOn, hideGtaOn) => {
            updateMenuLicenses(drive, fly, boat, gun, biz, hudOn, speedoOn, menuOn, hideGtaOn);
        });
        window.cef.on("menu:donate", (rub, schet, vip, antiBh, warns, law, inOrg, gunFull, fightFull) => {
            updateMenuDonate(rub, schet, vip, antiBh, warns, law, inOrg, gunFull, fightFull);
        });
        window.cef.on("menu:toggles", (hudOn, speedoOn, menuOn, hideGtaOn) => {
            setToggleBtn("tog-hud", hudOn);
            setToggleBtn("tog-speedo", speedoOn);
            setToggleBtn("tog-menu", menuOn);
            if (typeof hideGtaOn !== "undefined") {
                setToggleBtn("tog-gtahud", hideGtaOn);
            }
        });
        window.cef.on("menu:open", (tab) => openMenu(tab));
        window.cef.on("menu:close", () => closeMenu(false));
        window.cef.on("notify:push", (type, title, message) => pushToast(type, title, message));

        window.addEventListener("DOMContentLoaded", () => {
            emitToServer("cef:ui_ready");
        });
        if (document.readyState !== "loading") {
            emitToServer("cef:ui_ready");
        }
    } else {
        // ==================== STANDALONE BROWSER PREVIEW ====================
        document.body.classList.add("preview-bg");
        $("preview-bar").classList.remove("hidden");

        let pvSpeed = 84;
        let pvSpeedoOn = true;

        setHudVisible(true);
        updateHud(12, 47, 200, 1254800, 5400000, 88, 65, 76, 2, 14, 2, 35, 350);

        setSpeedoVisible(true);
        updateSpeedo(pvSpeed, 134, 200, 1, 1, 1, 1, 92, "Porsche Panamera", 320, 285);

        updateMenuProfile("Max_Cloony", 12, 14, 34, 60, 1254800, 5400000, 350, 77412, 0, 85, 0, 2, 7);
        updateMenuDetails("Полиция LS", "Бизнесмен", "GOLD VIP", "Мужской", "Дом #142", "Бизнес #18", "12/12/2026", 0, 250, 2, 1, 1);
        updateMenuLicenses(1, 1, 0, 1, 1, 1, 1, 1, 1);
        updateMenuDonate(350, 1200000, 1, 0, 0, 85, 1, 0, 0);

        $("pv-menu").addEventListener("click", () => {
            if (menuOpen) closeMenu(false);
            else openMenu(0);
        });
        $("pv-speedo").addEventListener("click", () => {
            pvSpeedoOn = !pvSpeedoOn;
            setSpeedoVisible(pvSpeedoOn);
        });
        $("pv-drive").addEventListener("click", () => {
            pvSpeed = (pvSpeed + 48) % 286;
            updateSpeedo(pvSpeed, Math.max(15, 160 - Math.floor(pvSpeed / 2)), 200, 1, 1, 1, 1, 92, "Porsche Panamera", 320, 285);
        });
        $("pv-toast").addEventListener("click", () => {
            pushToast("success", "SixSeven CEF", "Интерфейс работает в режиме предпросмотра!");
        });
    }
})();
