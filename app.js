(function () {
    "use strict";

    const hasCef = typeof window.cef !== "undefined";
    const $ = (id) => document.getElementById(id);

    function fmtNum(n) {
        const v = Number(n) || 0;
        return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    }

    function fmtMoney(n) {
        return "$" + fmtNum(n);
    }

    function escHtml(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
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
        const gearEl = $("speedo-gear");
        if (gearEl) {
            gearEl.textContent = computeGear(Math.round(displaySpeed), currentRealMax, speedoEngine);
        }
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
        setFocus(true);
    }

    function hasAnyOverlayOpen() {
        return !($("menu-backdrop").classList.contains("hidden")
            && $("garage-overlay").classList.contains("hidden")
            && $("car-overlay").classList.contains("hidden")
            && $("auth-overlay").classList.contains("hidden")
            && $("apanel-overlay").classList.contains("hidden"));
    }

    function closeMenu(notifyServer) {
        if (!menuOpen && $("menu-backdrop").classList.contains("hidden")) return;
        menuOpen = false;
        $("menu-backdrop").classList.add("hidden");
        if (!hasAnyOverlayOpen()) setFocus(false);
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
        lastAllLicenses = Boolean(Number(drive) && Number(fly) && Number(boat) && Number(gun) && Number(biz));
        updateAllLicensesCard();
    }

    let lastDonateState = { rub: 0, schet: 0, vip: 0, antiBh: 0, warns: 0, law: 0, inOrg: 0, gunFull: 0, fightFull: 0 };
    let lastAntiHunger = false;
    let lastAllLicenses = false;
    const livePrices = {
        antibhop: 30, antihunger: 50, gun_skills: 50, fight_skills: 50,
        respect: 50, law: 50, unwarn: 100, leave_org: 20, nickchange: 100,
        vip_1: 150, vip_2: 350, vip_3: 700,
        case_starter: 25, case_premium: 75, case_auto: 150,
        exchange_rate: 2000, car_15000_rub: 250, car_15001_rub: 450,
        car_15002_rub: 400, car_15003_rub: 480, car_15004_rub: 360, car_15005_rub: 180,
        all_licenses: 50
    };
    const DEV_PRICE_META = [
        { key: "antibhop", label: "Анти-БХОП (навсегда)", unit: "₽" },
        { key: "antihunger", label: "Анти-Голод (навсегда)", unit: "₽" },
        { key: "all_licenses", label: "Все лицензии (пакет)", unit: "₽" },
        { key: "gun_skills", label: "Скиллы оружия 100%", unit: "₽" },
        { key: "fight_skills", label: "Стили боя 100%", unit: "₽" },
        { key: "respect", label: "+10 респектов", unit: "₽" },
        { key: "law", label: "Законопослушность 100", unit: "₽" },
        { key: "unwarn", label: "Снять 1 Warn", unit: "₽" },
        { key: "leave_org", label: "Уволиться из орг.", unit: "₽" },
        { key: "nickchange", label: "Смена никнейма", unit: "₽" },
        { key: "vip_1", label: "BRONZE VIP", unit: "₽" },
        { key: "vip_2", label: "SILVER VIP", unit: "₽" },
        { key: "vip_3", label: "GOLD VIP", unit: "₽" },
        { key: "case_starter", label: "Стартовый кейс", unit: "₽" },
        { key: "case_premium", label: "Премиум кейс", unit: "₽" },
        { key: "case_auto", label: "Авто-кейс", unit: "₽" },
        { key: "exchange_rate", label: "Курс 1 ₽ -> $", unit: "$" },
        { key: "car_15000_rub", label: "Mercedes G63 AMG", unit: "₽" },
        { key: "car_15001_rub", label: "Porsche Panamera", unit: "₽" },
        { key: "car_15002_rub", label: "Audi RS6 Avant", unit: "₽" },
        { key: "car_15003_rub", label: "Nissan GT-R R35", unit: "₽" },
        { key: "car_15004_rub", label: "Mercedes E63 S", unit: "₽" },
        { key: "car_15005_rub", label: "Mitsubishi Pajero", unit: "₽" }
    ];

    function updateAllLicensesCard() {
        const card = $("d-card-alllic");
        const btn = $("d-btn-alllic");
        if (!card || !btn) return;
        card.classList.toggle("owned", lastAllLicenses);
        btn.disabled = lastAllLicenses;
        btn.classList.toggle("is-owned", lastAllLicenses);
        btn.textContent = lastAllLicenses ? "КУПЛЕНО" : `${fmtNum(livePrices.all_licenses)} ₽`;
    }

    function updateMenuDonate(rub, totalSchet, vipLevel, hasAntiBh, warns, law, inOrg, gunFull, fightFull) {
        lastDonateState = { rub, schet: totalSchet, vip: vipLevel, antiBh: hasAntiBh, warns, law, inOrg, gunFull, fightFull };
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
        $("d-rate-val").textContent = "1 ₽ = $" + fmtNum(livePrices.exchange_rate);
        $("d-exchange-preview").textContent = "$" + fmtNum(balance * livePrices.exchange_rate);
        $("d-btn-exchange").disabled = balance <= 0;

        const vipNames = ["НЕТ VIP", "BRONZE VIP", "SILVER VIP", "GOLD VIP"];
        const vipPill = $("d-vip-pill");
        vipPill.textContent = vipNames[Math.min(3, Math.max(0, vip))];
        vipPill.classList.toggle("active", vip > 0);
        for (let v = 1; v <= 3; v++) {
            const el = $("d-vip-" + v);
            if (el) el.classList.toggle("active", vip >= v);
            const vb = $("d-btn-vip-" + v);
            if (vb) {
                const owned = vip >= v;
                vb.disabled = owned;
                vb.textContent = owned ? "АКТИВЕН" : `${fmtNum(livePrices["vip_" + v])} ₽`;
            }
        }

        // Featured: Anti-BHOP
        $("d-card-antibhop").classList.toggle("owned", antiBh);
        $("d-antibhop-badge").classList.toggle("hidden", !antiBh);
        const bhBtn = $("d-btn-antibhop");
        bhBtn.disabled = antiBh;
        bhBtn.classList.toggle("is-owned", antiBh);
        bhBtn.textContent = antiBh ? "КУПЛЕНО" : `${fmtNum(livePrices.antibhop)} ₽`;

        // Gun skills
        $("d-card-gun").classList.toggle("owned", gunsMax);
        const gunBtn = $("d-btn-gun");
        gunBtn.disabled = gunsMax;
        gunBtn.classList.toggle("is-owned", gunsMax);
        gunBtn.textContent = gunsMax ? "100%" : `${fmtNum(livePrices.gun_skills)} ₽`;

        // Fight skills
        $("d-card-fight").classList.toggle("owned", fightMax);
        const fightBtn = $("d-btn-fight");
        fightBtn.disabled = fightMax;
        fightBtn.classList.toggle("is-owned", fightMax);
        fightBtn.textContent = fightMax ? "100%" : `${fmtNum(livePrices.fight_skills)} ₽`;

        // Respect
        const respBtn = $("d-btn-respect");
        respBtn.disabled = !member;
        respBtn.classList.toggle("is-muted", !member);
        respBtn.textContent = member ? `${fmtNum(livePrices.respect)} ₽` : "Нет орг.";

        // Law
        const lawMax = lawVal >= 100;
        $("d-card-law").classList.toggle("owned", lawMax);
        const lawBtn = $("d-btn-law");
        lawBtn.disabled = lawMax;
        lawBtn.classList.toggle("is-owned", lawMax);
        lawBtn.textContent = lawMax ? "100/100" : `${fmtNum(livePrices.law)} ₽`;

        // Unwarn
        $("d-warn-sub").textContent = "Активных варнов: " + warnCnt + " / 3";
        const warnBtn = $("d-btn-unwarn");
        warnBtn.disabled = warnCnt <= 0;
        warnBtn.classList.toggle("is-muted", warnCnt <= 0);
        warnBtn.textContent = warnCnt > 0 ? `${fmtNum(livePrices.unwarn)} ₽` : "Нет";

        // Leave org
        const leaveBtn = $("d-btn-leave");
        leaveBtn.disabled = !member;
        leaveBtn.classList.toggle("is-muted", !member);
        leaveBtn.textContent = member ? `${fmtNum(livePrices.leave_org)} ₽` : "Нет орг.";

        // Nick change & Anti-Hunger
        $("d-nick-title").textContent = `Смена ника (${fmtNum(livePrices.nickchange)} ₽)`;
        $("d-btn-nickchange").textContent = `${fmtNum(livePrices.nickchange)} ₽`;
        const ahBtn = $("d-btn-antihunger");
        if (ahBtn) ahBtn.textContent = lastAntiHunger ? "КУПЛЕНО" : `${fmtNum(livePrices.antihunger)} ₽`;
        updateAllLicensesCard();
    }

    function applyDonatePrices(pipe) {
        String(pipe || "").split("|").filter(Boolean).forEach((pair) => {
            const [k, v] = pair.split("~");
            const num = Number(v);
            if (k && Object.prototype.hasOwnProperty.call(livePrices, k) && num > 0) {
                livePrices[k] = num;
            }
        });
        $("case-card-starter").dataset.price = String(livePrices.case_starter);
        $("case-price-starter").textContent = `${fmtNum(livePrices.case_starter)} ₽`;
        $("case-card-premium").dataset.price = String(livePrices.case_premium);
        $("case-price-premium").textContent = `${fmtNum(livePrices.case_premium)} ₽`;
        $("case-card-auto").dataset.price = String(livePrices.case_auto);
        $("case-price-auto").textContent = `${fmtNum(livePrices.case_auto)} ₽`;
        const curCasePrice = livePrices["case_" + selectedCaseKey] || livePrices.case_starter;
        $("btn-case-spin").textContent = `Крутить кейс — ${fmtNum(curCasePrice)} ₽`;

        const s = lastDonateState;
        updateMenuDonate(s.rub, s.schet, s.vip, s.antiBh, s.warns, s.law, s.inOrg, s.gunFull, s.fightFull);
        renderDevPricesGrid();
    }

    function renderDevPricesGrid() {
        const grid = $("ap-dev-grid");
        if (!grid) return;
        grid.innerHTML = "";
        DEV_PRICE_META.forEach((m) => {
            const card = document.createElement("div");
            card.className = "dev-price-card";
            card.innerHTML = `
                <label>${m.label}</label>
                <div class="dev-price-input-row">
                    <input class="v2-input dev-price-inp" type="number" min="1" max="1000000" data-price-key="${m.key}" value="${livePrices[m.key]}" />
                    <span class="dev-price-unit">${m.unit}</span>
                </div>`;
            grid.appendChild(card);
        });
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
        window.cef.on("hud:update", (id, online, maxP, cash, bank, hp, arm, hunger, wanted, lvl, hh, mm, donate, _playerName) => {
            updateHud(id, online, maxP, cash, bank, hp, arm, hunger, wanted, lvl, hh, mm, donate);
        });

        window.cef.on("speedo:visible", (vis) => setSpeedoVisible(Boolean(Number(vis))));
        window.cef.on("speedo:update", (spd, fuel, maxFuel, eng, lgt, lock, belt, hpPct, vehName, maxScale, realMax) => {
            updateSpeedo(spd, fuel, maxFuel, eng, lgt, lock, belt, hpPct, vehName, maxScale, realMax);
        });

        window.cef.on("menu:profile", (name, id, lvl, exp, expNeed, cash, bank, donate, phone, warns, zakon, narko, wanted, rank, _adminLvl) => {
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

        // SixSeven v2.0 events
        window.cef.on("menu:bonuses", (dailyDay, canClaim, secsLeft, antiHunger, caseSpins) => {
            updateBonusesUi(dailyDay, canClaim, secsLeft, antiHunger, caseSpins);
        });
        window.cef.on("case:result", (caseId, winIdx, title, sub, rarity) => {
            playCaseRoulette(caseId, winIdx, title, sub, rarity);
        });
        window.cef.on("garage:open", (catPipe, ownPipe, cash, rub) => {
            openGarageOverlay(catPipe, ownPipe, cash, rub);
        });
        window.cef.on("garage:close", () => closeGarageOverlay(false));
        window.cef.on("car:open", (vname, eng, lgt, lock, hood, trunk, alm, belt, isVip, isCustomOwned) => {
            openCarOverlay(vname, eng, lgt, lock, hood, trunk, alm, belt, isVip, isCustomOwned);
        });
        window.cef.on("car:close", () => closeCarOverlay(false));
        window.cef.on("auth:show", (mode, nick, errMsg) => showAuthOverlay(mode, nick, errMsg));
        window.cef.on("auth:hide", () => hideAuthOverlay());
        window.cef.on("apanel:open", (alvl, aname, playersPipe) => openApanelOverlay(alvl, aname, playersPipe));
        window.cef.on("apanel:state", (radioOn, elecOn, candsPipe, richPipe, banksPipe, statsPipe) => {
            updateApanelState(radioOn, elecOn, candsPipe, richPipe, banksPipe, statsPipe);
        });
        window.cef.on("apanel:logs", (logsPipe) => renderApanelLogs(logsPipe));
        window.cef.on("apanel:close", () => closeApanelOverlay(false));
        window.cef.on("donate:prices", (pricesPipe) => applyDonatePrices(pricesPipe));
        window.cef.on("tuning:open", (vname, mid, baseMax, realMax, st, drChip, drOn, airS, airH, cash, rub, isPers) => {
            openTuningOverlay(vname, mid, baseMax, realMax, st, drChip, drOn, airS, airH, cash, rub, isPers);
        });
        window.cef.on("tuning:close", () => closeTuningOverlay(false));
        window.cef.on("phone:open", (nick, id, metaPipe, carName, carStatus, onPipe) => {
            openPhoneOverlay(nick, id, metaPipe, carName, carStatus, onPipe);
        });
        window.cef.on("phone:close", () => closePhoneOverlay(false));
        window.cef.on("phone:sms", (dir, otherNick, otherId, text) => {
            appendPhoneSms(dir, otherNick, otherId, text);
        });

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
        $("pv-tuning").addEventListener("click", () => {
            if (!$("tuning-overlay").classList.contains("hidden")) closeTuningOverlay(false);
            else openTuningOverlay("Nissan GT-R R35", 15003, 315, 337, 2, 1, 0, 1, 1, 4500000, 350, 1);
        });
        $("pv-phone").addEventListener("click", () => {
            if (!$("phone-overlay").classList.contains("hidden")) closePhoneOverlay(false);
            else openPhoneOverlay("Max_Cloony", 12, "77412|1254800|5400000|350|14|25|42|35000|337|211", "Nissan GT-R R35", "В гараже дома", "3~Ivan_Petrov~44120|7~Alex_Smith~88211");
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
    // ==================== SIXSEVEN v2.0 CONTROLLERS ====================
    let selectedCaseKey = "starter";
    let caseSpinning = false;
    let authMode = "login";
    let authSex = 1;
    let apPlayers = [];
    let apSelectedId = -1;
    let apAdminLvl = 0;
    let apActiveTab = "players";
    let apCmdFilterLvl = 0;
    let apPendingConfirmAct = "";

    const ADMIN_COMMANDS_REF = [
        // Level 1
        { lvl: 1, cmd: "/a [текст]", desc: "Админ-чат" },
        { lvl: 1, cmd: "/alogin", desc: "Авторизация администратора" },
        { lvl: 1, cmd: "/apanel", desc: "Админ-панель" },
        { lvl: 1, cmd: "/admins", desc: "Администрация онлайн" },
        { lvl: 1, cmd: "/pm [ID] [текст]", desc: "Ответ игроку" },
        { lvl: 1, cmd: "/mute [ID] [мин] [причина]", desc: "Бан чата" },
        { lvl: 1, cmd: "/jail [ID] [мин] [причина]", desc: "Посадить в тюрьму" },
        { lvl: 1, cmd: "/hp", desc: "Восстановить здоровье" },
        { lvl: 1, cmd: "/fstyle", desc: "Сменить стиль боя" },
        { lvl: 1, cmd: "/togphone", desc: "Вкл/выкл телефон" },
        { lvl: 1, cmd: "/richmans", desc: "Список мажоров онлайн" },
        // Level 2
        { lvl: 2, cmd: "/recon (/re) [ID] / /reoff", desc: "Слежка за игроком" },
        { lvl: 2, cmd: "/goto [ID]", desc: "Телепорт к игроку" },
        { lvl: 2, cmd: "/gm [ID]", desc: "Проверка на GM" },
        { lvl: 2, cmd: "/slap [ID]", desc: "Пнуть игрока" },
        { lvl: 2, cmd: "/freeze / /unfreeze [ID]", desc: "Заморозка/разморозка" },
        { lvl: 2, cmd: "/prison [ID] [мин]", desc: "Посадить в присон" },
        { lvl: 2, cmd: "/warn [ID] [причина]", desc: "Выдать предупреждение" },
        { lvl: 2, cmd: "/getstats [ID]", desc: "Статистика игрока" },
        { lvl: 2, cmd: "/getip / /pgetip [ID]", desc: "IP и подсеть" },
        { lvl: 2, cmd: "/skin [ID]", desc: "Сменить свой скин" },
        { lvl: 2, cmd: "/clearchat", desc: "Очистить чат всем" },
        { lvl: 2, cmd: "/agiverep [ID]", desc: "Выговор лидеру" },
        // Level 3
        { lvl: 3, cmd: "/kick [ID] [причина]", desc: "Кикнуть игрока" },
        { lvl: 3, cmd: "/ban [ID] [причина]", desc: "Заблокировать игрока" },
        { lvl: 3, cmd: "/gethere [ID]", desc: "Телепортировать к себе" },
        { lvl: 3, cmd: "/tp / /mark / /gotomark", desc: "Телепорты и метка" },
        { lvl: 3, cmd: "/sp [ID]", desc: "Телепорт на спавн" },
        { lvl: 3, cmd: "/ram", desc: "Войти в закрытый дом/бизнес" },
        { lvl: 3, cmd: "/weapons [ID]", desc: "Проверить оружие игрока" },
        { lvl: 3, cmd: "/setname [ID]", desc: "Одобрить смену ника" },
        { lvl: 3, cmd: "/forceskin [ID]", desc: "Отправить на смену скина" },
        { lvl: 3, cmd: "/weather [ID]", desc: "Сменить погоду" },
        { lvl: 3, cmd: "/edcand", desc: "Редактор кандидатов на выборах" },
        { lvl: 3, cmd: "/ooc [текст]", desc: "Общий OOC чат" },
        // Level 4
        { lvl: 4, cmd: "/uval [ID]", desc: "Уволить из организации" },
        { lvl: 4, cmd: "/noooc", desc: "Вкл/выкл OOC чат" },
        { lvl: 4, cmd: "/banip [IP]", desc: "Заблокировать IP" },
        { lvl: 4, cmd: "/GetBan_Playerip [IP]", desc: "Проверить бан IP" },
        { lvl: 4, cmd: "/agetip [ник]", desc: "IP оффлайн-игрока" },
        { lvl: 4, cmd: "/getoffstats [ник]", desc: "Статистика оффлайн-игрока" },
        { lvl: 4, cmd: "/spveh [радиус]", desc: "Респавн транспорта" },
        // Level 5
        { lvl: 5, cmd: "/veh [модель] [ц1] [ц2]", desc: "Создать транспорт" },
        { lvl: 5, cmd: "/cveh [15000..15005]", desc: "Создать реал-авто (FLA)" },
        { lvl: 5, cmd: "/delcar", desc: "Удалить созданный транспорт" },
        { lvl: 5, cmd: "/mkl [ID] [1-22]", desc: "Назначить лидером" },
        { lvl: 5, cmd: "/givegun [ID] [оруж] [патр]", desc: "Выдать оружие" },
        { lvl: 5, cmd: "/sethp [ID] [HP]", desc: "Установить HP" },
        { lvl: 5, cmd: "/setmodel [ID] [скин]", desc: "Временный скин" },
        { lvl: 5, cmd: "/offban [ник] [причина]", desc: "Оффлайн бан" },
        { lvl: 5, cmd: "/unban [ник] / /unbanip [IP]", desc: "Разбан игрока / IP" },
        { lvl: 5, cmd: "/GetBan_Player [ник]", desc: "Инфо о бане" },
        { lvl: 5, cmd: "/amembers [фракция]", desc: "Состав фракции" },
        { lvl: 5, cmd: "/apaint / /arace", desc: "Запуск пейнтбола / гонок" },
        // Level 6
        { lvl: 6, cmd: "/sban / /skick [ID]", desc: "Тихий бан / тихий кик" },
        { lvl: 6, cmd: "/unwarn [ID]", desc: "Снять предупреждение" },
        { lvl: 6, cmd: "/house [ID]", desc: "Телепорт к дому" },
        { lvl: 6, cmd: "/setmats [фракция] [кол-во]", desc: "Материалы склада" },
        { lvl: 6, cmd: "/fixveh [радиус]", desc: "Починить авто рядом" },
        { lvl: 6, cmd: "/aad [текст]", desc: "Объявление от админа" },
        { lvl: 6, cmd: "/saveall", desc: "Сохранить все данные в БД" },
        { lvl: 6, cmd: "/gmx", desc: "Рестарт сервера" },
        // Level 7
        { lvl: 7, cmd: "/makeleaders", desc: "Панель назначения лидера" },
        { lvl: 7, cmd: "/apref", desc: "Панель префиксов админов" },
        { lvl: 7, cmd: "/biz / /sbiz / /avtom [ID]", desc: "ТП к бизнесу / АЗС / СТО" },
        { lvl: 7, cmd: "/setskin [ID] [скин]", desc: "Выдать скин с сохранением" },
        { lvl: 7, cmd: "/setskill [ID] [оруж] [ур]", desc: "Скиллы оружия" },
        { lvl: 7, cmd: "/setgz [банда]", desc: "Сменить владельца гангзоны" },
        { lvl: 7, cmd: "/settime [час]", desc: "Время суток на сервере" },
        { lvl: 7, cmd: "/cnn / /cnnn [текст]", desc: "Текст на экран всем" },
        { lvl: 7, cmd: "/alock / /nofuel / /getint", desc: "Замок / бензин / интерьер" },
        // Level 8
        { lvl: 8, cmd: "/setmoney / /money [ID] [сумма]", desc: "Установить / выдать деньги" },
        { lvl: 8, cmd: "/giverub [ID] [сумма]", desc: "Выдать донат-рубли" },
        { lvl: 8, cmd: "/setprice [ключ] [цена]", desc: "Изменить цену в донате" },
        { lvl: 8, cmd: "/cefurl / /cefdev / /cefgta", desc: "Управление CEF-интерфейсом" },
        { lvl: 8, cmd: "/payday", desc: "Принудительный PayDay" },
        { lvl: 8, cmd: "/setstat / /editchar / /deleteaccount", desc: "Редактирование и удаление аккаунтов" },
        { lvl: 8, cmd: "/serverstat", desc: "Общая статистика сервера" },
        { lvl: 8, cmd: "/redit / /sethome / /setbiz / /setsbiz", desc: "Редактор домов, бизнесов и АЗС" },
        { lvl: 8, cmd: "/asellhouse / /asellbiz / /asellsbiz", desc: "Слёт имущества" },
        { lvl: 8, cmd: "/soe / /cmd", desc: "Редактор объектов / консоль" },
        // Level 9
        { lvl: 9, cmd: "/scmd / /unscmd [ID] [/ком]", desc: "Выдача / изъятие прав на команды" },
        { lvl: 9, cmd: "/makeadmins [ID] [0-9]", desc: "Назначить / снять админа" },
        // Level 10
        { lvl: 10, cmd: "/makeadmins [ID] [0-10]", desc: "Полный доступ владельца ко всем уровням 1–10" }
    ];

    const CASE_POOLS = {
        1: [
            { title: "$35,000", sub: "Валюта", rarity: "common" },
            { title: "$85,000", sub: "Хороший куш", rarity: "rare" },
            { title: "35 ₽", sub: "Донат", rarity: "epic" },
            { title: "Анти-БХОП", sub: "Навсегда", rarity: "epic" },
            { title: "100 ₽", sub: "ДЖЕКПОТ", rarity: "legendary" }
        ],
        2: [
            { title: "$180,000", sub: "Капитал", rarity: "common" },
            { title: "90 ₽", sub: "Донат", rarity: "rare" },
            { title: "Анти-Голод", sub: "Навсегда", rarity: "epic" },
            { title: "SILVER VIP", sub: "Статус", rarity: "epic" },
            { title: "300 ₽", sub: "ЛЕГЕНДА", rarity: "legendary" }
        ],
        3: [
            { title: "$450,000", sub: "На авто", rarity: "common" },
            { title: "180 ₽", sub: "Донат", rarity: "rare" },
            { title: "GOLD VIP", sub: "Макс VIP", rarity: "epic" },
            { title: "Pajero", sub: "В /garage", rarity: "epic" },
            { title: "G63 AMG", sub: "В /garage", rarity: "legendary" },
            { title: "E63 S", sub: "В /garage", rarity: "legendary" },
            { title: "Audi RS6", sub: "В /garage", rarity: "legendary" },
            { title: "Panamera", sub: "В /garage", rarity: "legendary" },
            { title: "GT-R R35", sub: "В /garage", rarity: "legendary" }
        ]
    };

    function updateBonusesUi(dailyDay, canClaim, secsLeft, antiHunger, caseSpins) {
        const day = Number(dailyDay) || 0;
        const avail = Boolean(Number(canClaim));
        const ah = Boolean(Number(antiHunger));

        $("case-spins-count").textContent = String(Number(caseSpins) || 0);

        // Anti-Hunger card state in Tab 3
        lastAntiHunger = ah;
        $("d-card-antihunger").classList.toggle("owned", ah);
        const ahBtn = $("d-btn-antihunger");
        ahBtn.disabled = ah;
        ahBtn.classList.toggle("is-owned", ah);
        ahBtn.textContent = ah ? "КУПЛЕНО" : `${fmtNum(livePrices.antihunger)} ₽`;

        // 7-day calendar
        for (let d = 1; d <= 7; d++) {
            const card = $("daily-day-" + d);
            if (!card) continue;
            card.classList.toggle("claimed", d <= day);
            card.classList.toggle("next-day", avail && d === (day + 1));
        }
        const claimBtn = $("btn-daily-claim");
        claimBtn.disabled = !avail;
        if (avail) {
            $("daily-status").textContent = `День ${day + 1} доступен! Нажмите, чтобы забрать бонус.`;
            claimBtn.textContent = "Забрать награду";
        } else {
            const hrs = Math.floor((Number(secsLeft) || 0) / 3600);
            const mins = Math.floor(((Number(secsLeft) || 0) % 3600) / 60);
            $("daily-status").textContent = `Следующая награда через ${hrs}ч ${mins}м (серия: ${day}/7)`;
            claimBtn.textContent = "Получено";
        }
    }

    function renderIdleCaseTrack(caseIdNum) {
        const pool = CASE_POOLS[caseIdNum] || CASE_POOLS[1];
        const track = $("case-track");
        track.style.transition = "none";
        track.style.transform = "translateX(0px)";
        track.innerHTML = "";
        for (let i = 0; i < 12; i++) {
            const it = pool[i % pool.length];
            const div = document.createElement("div");
            div.className = "r-tile " + it.rarity;
            div.innerHTML = `<strong>${it.title}</strong><span>${it.sub}</span>`;
            track.appendChild(div);
        }
    }

    function playCaseRoulette(caseId, winIdx, title, sub, rarity) {
        const pool = CASE_POOLS[Number(caseId)] || CASE_POOLS[1];
        const track = $("case-track");
        const winBox = $("case-win-box");
        caseSpinning = true;
        $("btn-case-spin").disabled = true;
        winBox.classList.add("hidden");

        track.style.transition = "none";
        track.style.transform = "translateX(0px)";
        track.innerHTML = "";

        const WIN_SLOT = 28;
        const TOTAL = 36;
        for (let i = 0; i < TOTAL; i++) {
            const it = (i === WIN_SLOT)
                ? { title: String(title), sub: String(sub), rarity: String(rarity || "rare") }
                : pool[Math.floor(Math.random() * pool.length)];
            const div = document.createElement("div");
            div.className = "r-tile " + it.rarity;
            div.innerHTML = `<strong>${it.title}</strong><span>${it.sub}</span>`;
            track.appendChild(div);
        }

        const vpWidth = track.parentElement.clientWidth || 560;
        const tileStep = 124; // 116px width + 8px gap
        const targetOffset = (WIN_SLOT * tileStep + 58 + 12) - (vpWidth / 2);

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                track.style.transition = "transform 4.2s cubic-bezier(0.12, 0.85, 0.18, 1)";
                track.style.transform = `translateX(-${Math.max(0, targetOffset)}px)`;
            });
        });

        setTimeout(() => {
            caseSpinning = false;
            $("btn-case-spin").disabled = false;
            $("case-win-title").textContent = String(title);
            $("case-win-sub").textContent = String(sub) + " — зачислено на аккаунт!";
            winBox.classList.remove("hidden");
            pushToast("success", "Выигрыш из кейса!", `${title} (${sub})`);
        }, 4350);
    }

    function openGarageOverlay(catPipe, ownPipe, cash, rub) {
        $("g-cash").textContent = fmtMoney(cash);
        $("g-rub").textContent = fmtNum(rub) + " ₽";

        const catEl = $("garage-catalog");
        catEl.innerHTML = "";
        String(catPipe || "").split("|").filter(Boolean).forEach((row) => {
            const [mid, name, maxKmh, pCash, pRub] = row.split("~");
            const card = document.createElement("div");
            card.className = "g-card";
            card.innerHTML = `
                <div class="g-card-top">
                    <strong>${escHtml(name)}</strong>
                    <span class="g-speed-pill">${escHtml(maxKmh)} км/ч</span>
                </div>
                <div class="g-btns">
                    <button class="g-btn-cash" data-ga="buy_cash:${escHtml(mid)}">${fmtMoney(pCash)}</button>
                    <button class="g-btn-rub" data-ga="buy_rub:${escHtml(mid)}">${fmtNum(pRub)} ₽</button>
                </div>`;
            catEl.appendChild(card);
        });

        const ownEl = $("garage-owned");
        ownEl.innerHTML = "";
        const ownRows = String(ownPipe || "").split("|").filter(Boolean);
        if (ownRows.length === 0) {
            ownEl.innerHTML = `<div class="g-empty">В гараже дома пока нет купленных авто. Приобретите выше (требуется дом) или выиграйте в Авто-кейсе!</div>`;
        } else {
            ownRows.forEach((row) => {
                const [dbId, mid, name, isActive, inGarage] = row.split("~");
                const isAct = Number(isActive) === 1;
                const div = document.createElement("div");
                div.className = "g-owned-row";
                div.innerHTML = `
                    <div>
                        <strong>${escHtml(name)}</strong>
                        <span>${isAct ? (Number(inGarage) === 1 ? "Стоит в гараже дома" : "На улице (активное авто дома)") : "В коллекции гаража дома"}</span>
                    </div>
                    <div class="g-owned-acts">
                        <button class="primary" data-ga="spawn:${escHtml(dbId)}">${isAct ? "Вернуть в гараж" : "Поставить в гараж"}</button>
                        <button data-ga="find:${escHtml(dbId)}">GPS</button>
                        <button class="danger" data-ga="sell:${escHtml(dbId)}">Продать</button>
                    </div>`;
                ownEl.appendChild(div);
            });
        }

        $("garage-overlay").classList.remove("hidden");
        setFocus(true);
    }

    function closeGarageOverlay(notifyServer) {
        $("garage-overlay").classList.add("hidden");
        if (notifyServer) {
            setFocus(false);
            emitToServer("cef:garage_action", "close");
        }
    }

    function openCarOverlay(vname, eng, lgt, lock, hood, trunk, alm, belt, isVip, isCustomOwned) {
        $("car-veh-name").textContent = String(vname || "Автомобиль");
        $("car-btn-engine").classList.toggle("on", Boolean(Number(eng)));
        $("car-btn-lights").classList.toggle("on", Boolean(Number(lgt)));
        $("car-btn-lock").classList.toggle("on", Boolean(Number(lock)));
        $("car-btn-hood").classList.toggle("on", Boolean(Number(hood)));
        $("car-btn-trunk").classList.toggle("on", Boolean(Number(trunk)));
        $("car-btn-alarm").classList.toggle("on", Boolean(Number(alm)));
        $("car-btn-belt").classList.toggle("on", Boolean(Number(belt)));
        $("car-btn-fix").disabled = !Boolean(Number(isVip));
        $("car-btn-park").disabled = !Boolean(Number(isCustomOwned));
        $("car-overlay").classList.remove("hidden");
        setFocus(true);
    }

    function closeCarOverlay(notifyServer) {
        $("car-overlay").classList.add("hidden");
        if (notifyServer) {
            setFocus(false);
            emitToServer("cef:car_action", "close");
        }
    }

    function showAuthOverlay(mode, nick, errMsg) {
        authMode = String(mode || "login");
        const isReg = authMode === "register";
        $("auth-title").textContent = isReg ? "Регистрация аккаунта" : "Добро пожаловать";
        $("auth-nick").textContent = String(nick || "Player");
        $("auth-sub").textContent = isReg
            ? "Придумайте пароль (6–15 латинских символов) и выберите пол персонажа."
            : "Введите пароль от вашего аккаунта для входа на SixSeven RP.";
        $("btn-auth-submit").textContent = isReg ? "Создать аккаунт" : "Войти в игру";
        $("auth-sex-row").classList.toggle("hidden", !isReg);
        const errEl = $("auth-error");
        if (errMsg && String(errMsg).length > 0) {
            errEl.textContent = String(errMsg);
            errEl.classList.remove("hidden");
        } else {
            errEl.classList.add("hidden");
        }
        $("auth-pass").value = "";
        $("auth-overlay").classList.remove("hidden");
        setFocus(true);
        setTimeout(() => $("auth-pass").focus(), 60);
    }

    function hideAuthOverlay() {
        $("auth-overlay").classList.add("hidden");
        setFocus(false);
    }

    function applyApanelAccess(lvlNum) {
        apAdminLvl = lvlNum;
        document.querySelectorAll("#apanel-overlay [data-min-lvl]").forEach((el) => {
            const req = Number(el.dataset.minLvl) || 1;
            el.classList.toggle("hidden", lvlNum < req);
        });
        const curBtn = document.querySelector(`.ap-tab-btn[data-ap-tab="${apActiveTab}"]`);
        if (curBtn && curBtn.classList.contains("hidden")) {
            switchApanelTab("players");
        }
        renderApanelCmdLevelPills();
        renderApanelCommands();
    }

    function openApanelOverlay(alvl, aname, playersPipe) {
        const lvlNum = Number(alvl) || 0;
        $("ap-admin-info").textContent = `${aname} • Админ ${lvlNum} ур.`;
        applyApanelAccess(lvlNum);
        if (lvlNum >= 8) renderDevPricesGrid();
        apPlayers = String(playersPipe || "").split("|").filter(Boolean).map((row) => {
            const [id, name, lvl, ping, hp, cash, rub, veh] = row.split("~");
            return { id: Number(id), name, lvl: Number(lvl), ping: Number(ping), hp: Number(hp), cash: Number(cash), rub: Number(rub), veh: Number(veh) };
        });
        if (apPlayers.length > 0 && !apPlayers.some((p) => p.id === apSelectedId)) {
            apSelectedId = apPlayers[0].id;
        }
        renderApanelPlayers();
        hideApanelConfirm();
        $("apanel-overlay").classList.remove("hidden");
        setFocus(true);
    }

    function updateApanelState(radioOn, elecOn, candsPipe, richPipe, banksPipe, statsPipe) {
        const rOn = Boolean(Number(radioOn));
        const rPill = $("ap-radio-pill");
        rPill.textContent = rOn ? "ВКЛ" : "ВЫКЛ";
        rPill.classList.toggle("on", rOn);
        rPill.classList.toggle("off", !rOn);

        const eOn = Boolean(Number(elecOn));
        const ePill = $("ap-elec-pill");
        ePill.textContent = eOn ? "ИДУТ" : "НЕ АКТИВНЫ";
        ePill.classList.toggle("on", eOn);
        ePill.classList.toggle("off", !eOn);

        const candsEl = $("ap-elec-cands");
        candsEl.innerHTML = "";
        String(candsPipe || "").split("|").filter(Boolean).forEach((row, idx) => {
            const [cname, votes] = row.split("~");
            const box = document.createElement("div");
            box.className = "ap-cand-box";
            box.innerHTML = `<strong>${idx + 1}. ${escHtml(cname || "—")}</strong><span>Голосов: ${fmtNum(votes || 0)}</span>`;
            candsEl.appendChild(box);
        });

        const richEl = $("ap-rich-list");
        richEl.innerHTML = "";
        const richRows = String(richPipe || "").split("|").filter(Boolean);
        $("ap-rich-count").textContent = `${richRows.length} игр.`;
        if (richRows.length === 0) {
            richEl.innerHTML = `<div class="g-empty">Игроков с капиталом от $1,000,000 сейчас нет в сети.</div>`;
        } else {
            richRows.forEach((row) => {
                const [pid, pname, pcash, pbank, pdon] = row.split("~");
                const div = document.createElement("div");
                div.className = "ap-rich-row";
                div.innerHTML = `<strong>${escHtml(pname)} [${escHtml(pid)}]</strong><span class="ap-rich-money">Нал: ${fmtMoney(pcash)}</span><span>Банк: ${fmtMoney(pbank)}</span><span class="ap-rich-rub">Донат: ${fmtNum(pdon)}</span>`;
                richEl.appendChild(div);
            });
        }

        if (apAdminLvl >= 8) {
            const banksEl = $("ap-banks-grid");
            banksEl.innerHTML = "";
            String(banksPipe || "").split("|").filter(Boolean).forEach((row) => {
                const [bname, bval] = row.split("~");
                const tile = document.createElement("div");
                tile.className = "ap-bank-tile";
                tile.innerHTML = `<span>${escHtml(bname)}</span><strong>${fmtMoney(bval)}</strong>`;
                banksEl.appendChild(tile);
            });

            const statsEl = $("ap-srv-stats");
            statsEl.innerHTML = "";
            const st = String(statsPipe || "").split("~");
            if (st.length >= 13) {
                const [bh, th, dn, dd, dc, db, da, bb, tb, bs, ts, onl, maxp] = st;
                const tiles = [
                    ["Онлайн", `${onl} / ${maxp}`],
                    ["Продано домов", `${bh} / ${th}`],
                    ["Продано бизнесов", `${bb} / ${tb}`],
                    ["Продано АЗС", `${bs} / ${ts}`],
                    ["Дома N / D", `N: ${dn} · D: ${dd}`],
                    ["Дома C / B", `C: ${dc} · B: ${db}`],
                    ["Дома класса A", `A: ${da}`],
                    ["Свободно домов", String(Math.max(0, Number(th) - Number(bh)))]
                ];
                tiles.forEach(([lbl, val]) => {
                    const t = document.createElement("div");
                    t.className = "ap-stat-tile";
                    t.innerHTML = `<span>${escHtml(lbl)}</span><strong>${escHtml(val)}</strong>`;
                    statsEl.appendChild(t);
                });
            }
        }
    }

    function renderApanelCmdLevelPills() {
        const box = $("ap-cmds-lvls");
        box.innerHTML = "";
        const maxL = Math.min(10, Math.max(1, apAdminLvl));
        if (apCmdFilterLvl > maxL) apCmdFilterLvl = 0;
        const allBtn = document.createElement("button");
        allBtn.className = "ap-log-flt" + (apCmdFilterLvl === 0 ? " active" : "");
        allBtn.textContent = `Все (1–${maxL})`;
        allBtn.addEventListener("click", () => { apCmdFilterLvl = 0; renderApanelCmdLevelPills(); renderApanelCommands(); });
        box.appendChild(allBtn);
        for (let l = 1; l <= maxL; l++) {
            const b = document.createElement("button");
            b.className = "ap-log-flt" + (apCmdFilterLvl === l ? " active" : "");
            b.textContent = `Ур. ${l}`;
            b.addEventListener("click", () => { apCmdFilterLvl = l; renderApanelCmdLevelPills(); renderApanelCommands(); });
            box.appendChild(b);
        }
    }

    function renderApanelCommands() {
        const list = $("ap-cmds-list");
        list.innerHTML = "";
        const q = ($("ap-cmds-search").value || "").trim().toLowerCase();
        const maxL = Math.min(10, Math.max(1, apAdminLvl));
        const items = ADMIN_COMMANDS_REF.filter((c) => {
            if (c.lvl > maxL) return false;
            if (apCmdFilterLvl > 0 && c.lvl !== apCmdFilterLvl) return false;
            if (q && !c.cmd.toLowerCase().includes(q) && !c.desc.toLowerCase().includes(q)) return false;
            return true;
        });
        if (items.length === 0) {
            list.innerHTML = `<div class="g-empty">Команды по запросу не найдены.</div>`;
            return;
        }
        items.forEach((c) => {
            const div = document.createElement("div");
            div.className = "ap-cmd-row";
            div.innerHTML = `<span class="ap-cmd-lvl">Ур. ${c.lvl}</span><code>${escHtml(c.cmd)}</code><span>${escHtml(c.desc)}</span>`;
            list.appendChild(div);
        });
    }

    function showApanelConfirm(act, msg) {
        apPendingConfirmAct = act;
        $("ap-confirm-text").textContent = msg;
        $("ap-confirm-bar").classList.remove("hidden");
    }
    function hideApanelConfirm() {
        apPendingConfirmAct = "";
        $("ap-confirm-bar").classList.add("hidden");
    }

    function renderApanelPlayers() {
        const q = ($("ap-search").value || "").trim().toLowerCase();
        const list = $("ap-players-list");
        list.innerHTML = "";
        const filtered = apPlayers.filter((p) => !q || p.name.toLowerCase().includes(q) || String(p.id) === q);
        filtered.forEach((p) => {
            const div = document.createElement("div");
            div.className = "ap-p-row" + (p.id === apSelectedId ? " selected" : "");
            div.innerHTML = `<div><strong>${escHtml(p.name)} [${p.id}]</strong><br/><span>LVL ${p.lvl} · ${fmtMoney(p.cash)} · ${p.rub} ₽</span></div><span>${p.ping} ms</span>`;
            div.addEventListener("click", () => {
                apSelectedId = p.id;
                renderApanelPlayers();
            });
            list.appendChild(div);
        });
        const sel = apPlayers.find((p) => p.id === apSelectedId);
        $("ap-sel-info").innerHTML = sel
            ? `<strong>${escHtml(sel.name)} [ID ${sel.id}]</strong> · Уровень: ${sel.lvl} · HP: ${sel.hp} · Пинг: ${sel.ping} ms<br/>Наличные: ${fmtMoney(sel.cash)} · Донат: ${sel.rub} ₽ · VehID: ${sel.veh}`
            : "Выберите игрока из списка слева";
    }

    function renderApanelLogs(logsPipe) {
        const list = $("ap-logs-list");
        list.innerHTML = "";
        const rows = String(logsPipe || "").split("|").filter(Boolean);
        if (rows.length === 0) {
            list.innerHTML = `<div class="g-empty">Записей логов в этой категории пока нет.</div>`;
            return;
        }
        rows.forEach((r) => {
            const [lid, cat, actor, target, action, dt] = r.split("~");
            const safeCat = ["donate", "punish", "promo", "cars", "server"].includes(cat) ? cat : "info";
            const div = document.createElement("div");
            div.className = "ap-log-row";
            div.innerHTML = `<span>${escHtml(dt)}</span><span class="ap-log-cat ${safeCat}">${escHtml(cat)}</span><strong>${escHtml(actor)} → ${escHtml(target)}</strong><span>${escHtml(action)}</span>`;
            list.appendChild(div);
        });
    }

    function closeApanelOverlay(notifyServer) {
        $("apanel-overlay").classList.add("hidden");
        if (notifyServer) {
            setFocus(false);
            emitToServer("cef:admin_action", "close|0");
        }
    }

    // Wire v2 UI events
    $("d-btn-nickchange").addEventListener("click", () => {
        const nick = ($("d-nick-input").value || "").trim();
        if (nick.length < 3) { pushToast("error", "Смена ника", "Введите новый ник (3–20 символов)."); return; }
        emitToServer("cef:donate_buy", "nickchange:" + nick);
    });

    $("btn-promo-apply").addEventListener("click", () => {
        const code = ($("promo-input").value || "").trim();
        if (code.length < 2) { pushToast("error", "Промокод", "Введите промокод."); return; }
        emitToServer("cef:promo_use", code);
        $("promo-input").value = "";
    });

    $("btn-daily-claim").addEventListener("click", () => {
        if ($("btn-daily-claim").disabled) return;
        emitToServer("cef:daily_claim", "claim");
    });

    document.querySelectorAll(".case-pick").forEach((el) => {
        el.addEventListener("click", () => {
            if (caseSpinning) return;
            selectedCaseKey = el.dataset.case;
            const price = el.dataset.price;
            document.querySelectorAll(".case-pick").forEach((c) => c.classList.toggle("active", c === el));
            $("btn-case-spin").textContent = `Крутить кейс — ${price} ₽`;
            renderIdleCaseTrack(selectedCaseKey === "starter" ? 1 : (selectedCaseKey === "premium" ? 2 : 3));
        });
    });

    $("btn-case-spin").addEventListener("click", () => {
        if (caseSpinning) return;
        emitToServer("cef:case_spin", selectedCaseKey);
        if (!hasCef) playCaseRoulette(selectedCaseKey === "starter" ? 1 : 2, 2, "100 ₽", "ДЖЕКПОТ!", "legendary");
    });
    renderIdleCaseTrack(1);

    $("btn-garage-close").addEventListener("click", () => closeGarageOverlay(true));
    $("garage-overlay").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-ga]");
        if (btn) emitToServer("cef:garage_action", btn.dataset.ga);
    });

    $("btn-car-close").addEventListener("click", () => closeCarOverlay(true));
    document.querySelectorAll("[data-car-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (!btn.disabled) emitToServer("cef:car_action", btn.dataset.carAct);
        });
    });

    document.querySelectorAll(".auth-sex-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            authSex = Number(btn.dataset.sex) || 1;
            document.querySelectorAll(".auth-sex-btn").forEach((b) => b.classList.toggle("active", b === btn));
        });
    });
    function submitCefAuth() {
        const pass = $("auth-pass").value || "";
        if (pass.length < 4) {
            $("auth-error").textContent = "Введите пароль.";
            $("auth-error").classList.remove("hidden");
            return;
        }
        if (pass.includes("|") || pass.includes(" ")) {
            $("auth-error").textContent = "Пароль не может содержать пробелы или символ |.";
            $("auth-error").classList.remove("hidden");
            return;
        }
        emitToServer("cef:auth_submit", `${authMode}|${pass}|${authSex}`);
    }
    $("btn-auth-submit").addEventListener("click", submitCefAuth);
    $("auth-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") submitCefAuth(); });
    $("btn-auth-classic").addEventListener("click", () => emitToServer("cef:auth_classic", "1"));

    $("btn-apanel-close").addEventListener("click", () => closeApanelOverlay(true));
    $("ap-btn-refresh").addEventListener("click", () => emitToServer("cef:admin_action", "refresh|0"));
    $("ap-btn-specoff").addEventListener("click", () => emitToServer("cef:admin_action", "specoff|0"));
    $("ap-search").addEventListener("input", renderApanelPlayers);

    function switchApanelTab(which) {
        const views = ["players", "events", "offline", "cmds", "logs", "dev", "prices"];
        const btn = $("ap-tab-" + which);
        if (btn && btn.classList.contains("hidden")) which = "players";
        apActiveTab = which;
        views.forEach((v) => {
            const t = $("ap-tab-" + v);
            const p = $("ap-view-" + v);
            if (t) t.classList.toggle("active", v === which);
            if (p) p.classList.toggle("hidden", v !== which);
        });
        hideApanelConfirm();
        if (which === "logs") emitToServer("cef:admin_logs", "all");
        if (which === "prices") renderDevPricesGrid();
        if (which === "cmds") renderApanelCommands();
        if (which === "events" || which === "dev") emitToServer("cef:admin_action", "sync_state|0");
    }

    document.querySelectorAll(".ap-tab-btn[data-ap-tab]").forEach((btn) => {
        btn.addEventListener("click", () => switchApanelTab(btn.dataset.apTab));
    });
    $("ap-cmds-search").addEventListener("input", renderApanelCommands);

    document.querySelectorAll("[data-ap-srv]").forEach((btn) => {
        btn.addEventListener("click", () => {
            emitToServer("cef:admin_action", `${btn.dataset.apSrv}|0`);
        });
    });
    document.querySelectorAll("[data-ap-confirm]").forEach((btn) => {
        btn.addEventListener("click", () => {
            showApanelConfirm(btn.dataset.apConfirm, btn.dataset.confirmMsg || "Подтвердить действие?");
        });
    });
    $("ap-confirm-cancel").addEventListener("click", hideApanelConfirm);
    $("ap-confirm-yes").addEventListener("click", () => {
        if (!apPendingConfirmAct) return;
        const act = apPendingConfirmAct;
        hideApanelConfirm();
        emitToServer("cef:admin_action", act.includes("|") ? act : `${act}|0`);
    });

    $("ap-btn-off-prison").addEventListener("click", () => {
        const nick = ($("ap-off-prison-nick").value || "").trim().replace(/\|/g, "");
        if (nick.length < 3) { pushToast("warning", "Оффлайн присон", "Введите точный ник игрока."); return; }
        emitToServer("cef:admin_action", `off_prison|${nick}`);
        $("ap-off-prison-nick").value = "";
    });
    $("ap-btn-off-unlead").addEventListener("click", () => {
        const nick = ($("ap-off-unlead-nick").value || "").trim().replace(/\|/g, "");
        if (nick.length < 3) { pushToast("warning", "Снять с лидерки", "Введите точный ник игрока."); return; }
        emitToServer("cef:admin_action", `off_unlead|${nick}`);
        $("ap-off-unlead-nick").value = "";
    });

    $("btn-dev-save-prices").addEventListener("click", () => {
        const parts = [];
        document.querySelectorAll(".dev-price-inp").forEach((inp) => {
            const k = inp.dataset.priceKey;
            const v = Math.floor(Number(inp.value) || 0);
            if (k && v >= 1 && v <= 1000000) parts.push(`${k}~${v}`);
        });
        if (parts.length > 0) emitToServer("cef:dev_prices", "bulk|" + parts.join("|"));
    });
    $("btn-dev-reset-prices").addEventListener("click", () => {
        emitToServer("cef:dev_prices", "reset");
    });
    document.querySelectorAll(".ap-log-flt").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".ap-log-flt").forEach((b) => b.classList.toggle("active", b === btn));
            emitToServer("cef:admin_logs", btn.dataset.logCat);
        });
    });
    document.querySelectorAll("[data-ap-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (apSelectedId < 0) { pushToast("warning", "Админ-панель", "Выберите игрока слева."); return; }
            const act = btn.dataset.apAct;
            const param = ($("ap-param").value || "").trim().replace(/\|/g, " ");
            const reason = ($("ap-reason").value || "").trim().replace(/\|/g, " ");
            if (act === "mute") emitToServer("cef:admin_action", `mute|${apSelectedId}|${param || "15"}|${reason}`);
            else if (act === "ban") emitToServer("cef:admin_action", `ban|${apSelectedId}|${param || "7"}|${reason}`);
            else if (act === "car" || act === "rub") emitToServer("cef:admin_action", `${act}|${apSelectedId}|${param}`);
            else if (act === "warn" || act === "kick") emitToServer("cef:admin_action", `${act}|${apSelectedId}|${reason}`);
            else emitToServer("cef:admin_action", `${act}|${apSelectedId}`);
        });
    });

    // ==================== SYSTEM #11: CHIP-TUNING ATELIER (/tuning) ====================
    const TUN_PAINTS = [
        { c1: 1, c2: 1, hex: "#f1f5f9", name: "Белый жемчуг" },
        { c1: 0, c2: 0, hex: "#111827", name: "Чёрный обсидиан" },
        { c1: 13, c2: 13, hex: "#475569", name: "Графит" },
        { c1: 79, c2: 79, hex: "#38bdf8", name: "Ледяной синий" },
        { c1: 2, c2: 2, hex: "#1d4ed8", name: "Сапфир" },
        { c1: 16, c2: 16, hex: "#10b981", name: "Изумруд" },
        { c1: 3, c2: 3, hex: "#dc2626", name: "Кармин" },
        { c1: 74, c2: 74, hex: "#7f1d1d", name: "Бордо" },
        { c1: 6, c2: 6, hex: "#f59e0b", name: "Янтарь" },
        { c1: 126, c2: 126, hex: "#a855f7", name: "Ультрафиолет" },
        { c1: 86, c2: 86, hex: "#14b8a6", name: "Мята" },
        { c1: 8, c2: 8, hex: "#94a3b8", name: "Титан серебро" },
    ];

    (function initPaintSwatches() {
        const grid = $("tun-paint-grid");
        if (!grid) return;
        grid.innerHTML = "";
        TUN_PAINTS.forEach((p) => {
            const b = document.createElement("button");
            b.className = "tun-swatch";
            b.style.background = p.hex;
            b.title = p.name + " ($25 000)";
            b.dataset.tun = `paint|${p.c1}|${p.c2}`;
            grid.appendChild(b);
        });
    })();

    function openTuningOverlay(vname, mid, baseMax, realMax, st, drChip, drOn, airS, airH, cash, rub, isPers) {
        $("tun-veh-name").textContent = `${vname} (ID ${mid})`;
        const bMax = Number(baseMax) || 0;
        const rMax = Number(realMax) || bMax;
        $("tun-speed-info").textContent = (rMax > bMax) ? `Макс: ${bMax} → ${rMax} км/ч` : `Макс: ${rMax} км/ч`;
        const saveTag = $("tun-save-badge");
        saveTag.textContent = Number(isPers) ? "Сохраняется в БД" : "Временное авто";
        saveTag.classList.toggle("temp", !Number(isPers));
        $("tun-cash").textContent = fmtMoney(cash);
        $("tun-rub").textContent = fmtNum(rub) + " ₽";

        const stage = Number(st) || 0;
        [1, 2, 3].forEach((n) => {
            const card = $("tun-stage-" + n);
            const badge = $("tun-st" + n + "-badge");
            if (card) card.classList.toggle("active", stage === n);
            if (badge) {
                if (stage === n) badge.textContent = "УСТАНОВЛЕН";
                else badge.textContent = n === 1 ? "+10 км/ч · +7% разгон" : (n === 2 ? "+22 км/ч · +14% разгон" : "+35 км/ч · +22% разгон");
            }
        });

        const hasDr = Number(drChip) === 1;
        const onDr  = Number(drOn) === 1;
        const drSt  = $("tun-drift-status");
        drSt.textContent = !hasDr ? "Не установлен" : (onDr ? "ДРИФТ ВКЛ" : "ГРИП (выкл)");
        drSt.className = "tun-state-pill" + (onDr ? " on" : (hasDr ? " ice" : ""));
        $("tun-drift-buy").classList.toggle("hidden", hasDr);
        $("tun-drift-ctrl").classList.toggle("hidden", !hasDr);

        const hasAir = Number(airS) === 1;
        const hAir   = Number(airH) || 0;
        const airSt  = $("tun-air-status");
        airSt.textContent = !hasAir ? "Не установлена" : (hAir === 1 ? "СПОРТ (-)" : (hAir === 2 ? "ОФФРОУД (+)" : "СТОК"));
        airSt.className = "tun-state-pill" + (hasAir ? " ice" : "");
        $("tun-air-buy").classList.toggle("hidden", hasAir);
        $("tun-air-ctrl").classList.toggle("hidden", !hasAir);
        [0, 1, 2].forEach((h) => {
            const ab = $("btn-air-" + h);
            if (ab) ab.classList.toggle("active", hasAir && hAir === h);
        });

        $("tuning-overlay").classList.remove("hidden");
        setFocus(true);
    }

    function closeTuningOverlay(notifyServer) {
        $("tuning-overlay").classList.add("hidden");
        if (notifyServer) {
            setFocus(false);
            emitToServer("cef:tuning_action", "close");
        }
    }

    $("btn-tuning-close").addEventListener("click", () => closeTuningOverlay(true));
    $("tun-stage-reset").addEventListener("click", () => emitToServer("cef:tuning_action", "stage|0|cash"));
    $("tuning-overlay").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-tun]");
        if (btn) emitToServer("cef:tuning_action", btn.dataset.tun);
    });

    // ==================== SYSTEM #12: SIXSEVEN OS SMARTPHONE (/phone) ====================
    let phoneCurrentApp = "home";
    const phoneSmsList = [];

    function switchPhoneApp(appName) {
        phoneCurrentApp = appName || "home";
        const titles = { home: "Главная", bank: "Банк-онлайн", car: "Моё авто", gps: "GPS Навигатор", comms: "Связь и Службы" };
        ["home", "bank", "car", "gps", "comms"].forEach((k) => {
            const v = $("ph-view-" + k);
            if (v) v.classList.toggle("hidden", k !== phoneCurrentApp);
        });
        $("ph-subhead").classList.toggle("hidden", phoneCurrentApp === "home");
        $("ph-sub-title").textContent = titles[phoneCurrentApp] || "SixSeven OS";
    }

    function openPhoneOverlay(nick, id, metaPipe, carName, carStatus, onPipe) {
        const m = String(metaPipe || "").split("|").map((x) => Number(x) || 0);
        const pNum = m[0], cash = m[1], bank = m[2], rub = m[3];
        const hh = m[4], mm = m[5], houseId = m[6], houseTax = m[7], carMax = m[8], tunPack = m[9];
        const cStage = Math.floor(tunPack / 100);
        const cDrift = Math.floor((tunPack % 100) / 10);
        const cAir   = tunPack % 10;

        $("ph-time").textContent = `${pad2(hh)}:${pad2(mm)}`;
        $("ph-user-name").textContent = nick || "Player";
        $("ph-user-num").textContent = `ID ${id} · тел. ${pNum || "—"}`;
        $("ph-cash").textContent = fmtMoney(cash);
        $("ph-bank").textContent = fmtMoney(bank);
        $("ph-bank-big").textContent = fmtMoney(bank);
        $("ph-rub").textContent = fmtNum(rub) + " ₽";

        $("ph-house-lbl").textContent = (houseId >= 0) ? `Дом #${houseId}` : "Дом: отсутствует";
        $("ph-house-tax").textContent = (houseId >= 0) ? `Налог: ${fmtMoney(houseTax)}` : "—";
        $("btn-ph-pay10").disabled = (houseId < 0);
        $("btn-ph-pay50").disabled = (houseId < 0);

        $("ph-home-car").textContent = carName || "Нет авто";
        $("ph-home-car-st").textContent = carStatus || "—";
        $("ph-car-name").textContent = carName || "Нет авто";
        $("ph-car-meta").textContent = `${carStatus || "—"} · ${carMax > 0 ? (carMax + " км/ч") : "—"}`;

        const tags = $("ph-car-tags");
        tags.innerHTML = "";
        const tagItems = [];
        if (cStage > 0) tagItems.push(`Stage ${cStage}`);
        if (cDrift > 0) tagItems.push("Дрифт-чип");
        if (cAir > 0)   tagItems.push("Пневма");
        if (!tagItems.length) tagItems.push("Заводской сток");
        tagItems.forEach((t) => {
            const sp = document.createElement("span");
            sp.className = "ph-tag";
            sp.textContent = t;
            tags.appendChild(sp);
        });

        // Populate online players dropdowns (bank transfer & SMS)
        const opts = ['<option value="">— Выбрать игрока онлайн —</option>'];
        if (onPipe) {
            String(onPipe).split("|").forEach((row) => {
                if (!row) return;
                const p = row.split("~");
                if (p.length >= 2) {
                    opts.push(`<option value="${escHtml(p[0])}">[${escHtml(p[0])}] ${escHtml(p[1])}</option>`);
                }
            });
        }
        $("ph-tr-pick").innerHTML = opts.join("");
        $("ph-sms-pick").innerHTML = opts.join("");

        $("phone-overlay").classList.remove("hidden");
        setFocus(true);
    }

    function appendPhoneSms(dir, otherNick, otherId, text) {
        phoneSmsList.push({ dir, otherNick, otherId, text });
        if (phoneSmsList.length > 30) phoneSmsList.shift();
        const log = $("ph-sms-log");
        if (!log) return;
        log.innerHTML = "";
        phoneSmsList.forEach((m) => {
            const div = document.createElement("div");
            div.className = "ph-sms-msg " + (m.dir === "out" ? "out" : "in");
            const prefix = m.dir === "out" ? `Кому: ${m.otherNick}[${m.otherId}]` : `От: ${m.otherNick}[${m.otherId}]`;
            div.innerHTML = `<small>${escHtml(prefix)}</small>${escHtml(m.text)}`;
            log.appendChild(div);
        });
        log.scrollTop = log.scrollHeight;
    }

    function closePhoneOverlay(notifyServer) {
        $("phone-overlay").classList.add("hidden");
        switchPhoneApp("home");
        if (notifyServer) {
            setFocus(false);
            emitToServer("cef:phone_action", "close");
        }
    }

    $("btn-phone-close").addEventListener("click", () => closePhoneOverlay(true));
    $("btn-ph-back").addEventListener("click", () => switchPhoneApp("home"));
    $("btn-ph-homebar").addEventListener("click", () => switchPhoneApp("home"));
    $("btn-ph-refresh").addEventListener("click", () => emitToServer("cef:phone_action", "refresh"));
    $("ph-tr-pick").addEventListener("change", () => { if ($("ph-tr-pick").value) $("ph-tr-id").value = $("ph-tr-pick").value; });
    $("ph-sms-pick").addEventListener("change", () => { if ($("ph-sms-pick").value) $("ph-sms-id").value = $("ph-sms-pick").value; });

    $("btn-ph-transfer").addEventListener("click", () => {
        const tid = ($("ph-tr-id").value || "").trim();
        const amt = ($("ph-tr-amt").value || "").trim();
        if (!tid || !amt) { pushToast("warning", "Банк-онлайн", "Укажите ID получателя и сумму."); return; }
        emitToServer("cef:phone_action", `transfer|${tid}|${amt}`);
        $("ph-tr-amt").value = "";
    });

    function sendPhoneSms() {
        const tid = ($("ph-sms-id").value || "").trim();
        const txt = ($("ph-sms-text").value || "").trim().replace(/\|/g, " ");
        if (!tid || !txt) { pushToast("warning", "SMS", "Укажите ID абонента и текст."); return; }
        emitToServer("cef:phone_action", `sms|${tid}|${txt}`);
        $("ph-sms-text").value = "";
    }
    $("btn-ph-sms").addEventListener("click", sendPhoneSms);
    $("ph-sms-text").addEventListener("keydown", (e) => { if (e.key === "Enter") sendPhoneSms(); });

    $("phone-overlay").addEventListener("click", (e) => {
        const appBtn = e.target.closest("[data-ph-app]");
        if (appBtn) { switchPhoneApp(appBtn.dataset.phApp); return; }
        const payBtn = e.target.closest("[data-ph-pay]");
        if (payBtn && !payBtn.disabled) { emitToServer("cef:phone_action", "pay_house|" + payBtn.dataset.phPay); return; }
        const gpsBtn = e.target.closest("[data-ph-gps]");
        if (gpsBtn) { emitToServer("cef:phone_action", "gps|" + gpsBtn.dataset.phGps); return; }
        const carBtn = e.target.closest("[data-ph-car]");
        if (carBtn) { emitToServer("cef:phone_action", "car|" + carBtn.dataset.phCar); return; }
        const svcBtn = e.target.closest("[data-ph-svc]");
        if (svcBtn) { emitToServer("cef:phone_action", "service|" + svcBtn.dataset.phSvc); return; }
    });

    window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (!$("garage-overlay").classList.contains("hidden")) { e.preventDefault(); closeGarageOverlay(true); }
            else if (!$("car-overlay").classList.contains("hidden")) { e.preventDefault(); closeCarOverlay(true); }
            else if (!$("apanel-overlay").classList.contains("hidden")) { e.preventDefault(); closeApanelOverlay(true); }
            else if (!$("tuning-overlay").classList.contains("hidden")) { e.preventDefault(); closeTuningOverlay(true); }
            else if (!$("phone-overlay").classList.contains("hidden")) { e.preventDefault(); closePhoneOverlay(true); }
        }
    });
})();
