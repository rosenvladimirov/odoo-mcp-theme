/** @odoo-module **/
// Copyright 2026 Rosen Vladimirov <vladimirov.rosen@gmail.com>
// License LGPL-3.0 or later (https://www.gnu.org/licenses/lgpl).

import { Component, useState, useRef, onMounted, onWillUnmount, useEffect } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { router } from "@web/core/browser/router";
import { browser } from "@web/core/browser/browser";
import { useService } from "@web/core/utils/hooks";
import { fuzzyLookup } from "@web/core/utils/search";
import { McpAppIcon } from "@theme_mcp_works_backend/webclient/app_icon/app_icon";
import { cloneLive } from "./recent_places";

// миниатюрата в покой и уголемена (при фокус), в px — числата отиват в CSS
const THUMB_W = 168;
const THUMB_W_FOCUS = 300;
// колко менюта най-много при търсене
const MENU_LIMIT = 40;

/* „Покажи приложенията“ — решетка на цял екран, отваряна от бутона в дока
   (като app grid-а на GNOME Shell и началното меню на EE).

   Отгоре: търсене. Под него: последните места (регистърът mcp_recent_places)
   като миниатюри отляво надясно, най-новото първо; при фокус миниатюрата
   расте. Отдолу: плочките на приложенията — McpAppIcon, т.е. иконсетът на
   темата (ключът `mcp_icon` от манифеста, после картата APP_ICONS). При
   търсене местата се скриват, а освен приложенията се търси и в менютата.

   Клавиатура: писане → търсене; стрелки → избор по позицията на екрана
   (места, плочки, менюта — едно поле); Enter → отваря; Esc → първо
   изчиства търсенето, после затваря. */
export class McpAppGrid extends Component {
    static template = "theme_mcp_works_backend.McpAppGrid";
    static components = { McpAppIcon };
    static props = {
        apps: Array,
        currentAppId: { optional: true },
        onSelect: Function,
        onClose: Function,
    };

    setup() {
        this.menu = useService("menu");
        this.action = useService("action");
        this.recentService = useService("mcp_recent_places");
        this.searchRef = useRef("search");
        this.rootRef = useRef("root");

        // мястото, от което е отворена решетката, се снима точно сега
        this.recentService.refresh();
        this.places = this.recentService.list();
        this.currentKey = this.recentService.currentKey();
        this.menuIndex = this._buildMenuIndex();

        const appIdx = this.props.apps.findIndex((a) => a.id === this.props.currentAppId);
        this.state = useState({
            query: "",
            focus: this.places.length + Math.max(appIdx, 0),
        });

        onMounted(() => {
            this._mountThumbs();
            this.searchRef.el?.focus();
        });

        // Esc и стрелките се хващат на документа в capture фазата: иначе
        // горещите клавиши на Odoo (и затварянето на диалози) ги изяждат
        this._onKeydown = (ev) => this.onKeydown(ev);
        document.addEventListener("keydown", this._onKeydown, true);
        onWillUnmount(() => document.removeEventListener("keydown", this._onKeydown, true));

        // избраното да е видимо при превъртане със стрелките
        useEffect(
            () => {
                this._navEl(this.state.focus)?.scrollIntoView({ block: "nearest", inline: "nearest" });
            },
            () => [this.state.focus, this.state.query]
        );
    }

    // ── Данни ──────────────────────────────────────────────────────

    /* Всички менюта с действие под приложенията, с пътя им
       („Продажби / Поръчки / Клиенти“). Самите приложения са плочки. */
    _buildMenuIndex() {
        const out = [];
        const walk = (menuId, path, app) => {
            const m = this.menu.getMenu(menuId);
            if (!m) {
                return;
            }
            const here = [...path, m.name];
            if (m.actionID && m.id !== app.id) {
                out.push({ id: m.id, menu: m, app, path: here.join(" / "), name: m.name });
            }
            for (const child of m.children || []) {
                walk(child, here, app);
            }
        };
        for (const app of this.props.apps) {
            for (const child of app.children || []) {
                walk(child, [app.name], app);
            }
        }
        return out;
    }

    get searching() {
        return !!this.state.query.trim();
    }

    get apps() {
        const q = this.state.query.trim();
        if (!q) {
            return this.props.apps;
        }
        return fuzzyLookup(q, this.props.apps, (app) => app.name || "");
    }

    get menus() {
        const q = this.state.query.trim();
        if (!q) {
            return [];
        }
        return fuzzyLookup(q, this.menuIndex, (m) => m.path).slice(0, MENU_LIMIT);
    }

    /* Местата за показване; при търсене — никакви (като в GNOME). */
    get recent() {
        return this.searching ? [] : this.places;
    }

    /* Едно поле за избора: места → плочки → менюта, в този ред. */
    get navItems() {
        return [
            ...this.recent.map((place) => ({ type: "place", place })),
            ...this.apps.map((app) => ({ type: "app", app })),
            ...this.menus.map((entry) => ({ type: "menu", entry })),
        ];
    }

    placeApp(place) {
        return place.appId ? this.menu.getMenu(place.appId) : null;
    }

    placeTime(place) {
        const d = new Date(place.time);
        return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }

    /* Пропорцията и мащабът на миниатюрата — CSS ги смята с --mcp-thumb-n
       (ширината като число), за да расте плавно при фокус. */
    thumbStyle(place) {
        const snap = place.snapshot;
        const ratio = snap ? snap.height / snap.width : 0.6;
        return `--mcp-thumb-ratio: ${ratio.toFixed(4)}; --mcp-src-w: ${snap ? Math.round(snap.width) : 1000};`;
    }

    get recentRowStyle() {
        // редът пази място за уголемената миниатюра — решетката не скача
        const ratio = Math.max(
            0.6,
            ...this.places.map((p) => (p.snapshot ? p.snapshot.height / p.snapshot.width : 0.6))
        );
        return `--mcp-thumb-w: ${THUMB_W}; --mcp-thumb-w-focus: ${THUMB_W_FOCUS}; --mcp-recent-h: ${Math.round(THUMB_W_FOCUS * ratio)}px;`;
    }

    // ── Миниатюрите ───────────────────────────────────────────────

    _mountThumbs() {
        const root = this.rootRef.el;
        if (!root) {
            return;
        }
        for (const place of this.places) {
            const snap = place.snapshot;
            const frame = root.querySelector(`.mcp_app_grid_thumb_frame[data-key="${CSS.escape(place.key)}"]`);
            if (!snap || !frame) {
                continue;
            }
            // копие на копието — пазеното в регистъра остава непокътнато
            const stage = document.createElement("div");
            stage.className = "mcp_app_grid_thumb_stage";
            stage.style.width = `${snap.width}px`;
            stage.style.height = `${snap.height}px`;
            stage.appendChild(cloneLive(snap.node));
            frame.appendChild(stage);
        }
    }

    // ── Текстове ──────────────────────────────────────────────────

    get placeholder() {
        return _t("Search apps and menus…");
    }

    get closeTitle() {
        return _t("Close (Esc)");
    }

    get noResults() {
        return _t("No apps found");
    }

    get menusLabel() {
        return _t("Menus");
    }

    // ── Действия ──────────────────────────────────────────────────

    async openPlace(place) {
        this.props.onClose();
        if (place.key === this.currentKey) {
            // текущото място е точно отдолу — затварянето е връщането
            return;
        }
        try {
            await this.action.loadState(router.urlToState(new URL(place.url, browser.location.origin)));
        } catch {
            // мястото вече го няма (изтрит запис, махнато действие) — пълно зареждане
            browser.location.assign(place.url);
        }
    }

    openMenu(entry) {
        this.props.onClose();
        this.menu.selectMenu(entry.menu);
    }

    activate(item) {
        if (!item) {
            return;
        }
        if (item.type === "place") {
            this.openPlace(item.place);
        } else if (item.type === "app") {
            this.props.onSelect(item.app);
        } else {
            this.openMenu(item.entry);
        }
    }

    // ── Клавиатура и мишка ────────────────────────────────────────

    _navEl(index) {
        return this.rootRef.el?.querySelector(`[data-nav="${index}"]`);
    }

    /* Нагоре/надолу по позицията на екрана: най-близкият елемент в посоката
       (първо по вертикала, после по хоризонтала) — работи между миниатюрите,
       решетката и списъка с менюта, каквато и да е ширината. */
    _spatial(index, dir) {
        const cur = this._navEl(index);
        if (!cur) {
            return index;
        }
        const c = cur.getBoundingClientRect();
        const cx = c.left + c.width / 2;
        let best = index;
        let bestScore = Infinity;
        for (const el of this.rootRef.el.querySelectorAll("[data-nav]")) {
            const r = el.getBoundingClientRect();
            const dy = dir > 0 ? r.top - c.bottom : c.top - r.bottom;
            if (dy < -1) {
                continue;
            }
            const dx = Math.abs(r.left + r.width / 2 - cx);
            const score = dy * 1000 + dx;
            if (score < bestScore) {
                bestScore = score;
                best = Number(el.dataset.nav);
            }
        }
        return best;
    }

    onInput() {
        // стойността идва през t-model; изборът отива на първия резултат
        this.state.focus = 0;
    }

    onKeydown(ev) {
        const count = this.navItems.length;
        let focus = Math.min(this.state.focus, Math.max(count - 1, 0));
        switch (ev.key) {
            case "Escape":
                if (this.state.query) {
                    this.state.query = "";
                    focus = this.places.length;
                } else {
                    this.props.onClose();
                }
                break;
            case "Enter":
                this.activate(this.navItems[focus]);
                break;
            case "ArrowRight":
                focus = Math.min(count - 1, focus + 1);
                break;
            case "ArrowLeft":
                focus = Math.max(0, focus - 1);
                break;
            case "ArrowDown":
                focus = this._spatial(focus, 1);
                break;
            case "ArrowUp":
                focus = this._spatial(focus, -1);
                break;
            default:
                // всеки друг клавиш отива в търсенето (полето държи фокуса)
                if (document.activeElement !== this.searchRef.el
                        && ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
                    this.searchRef.el?.focus();
                }
                return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key !== "Enter") {
            this.state.focus = Math.max(0, focus);
        }
    }

    /* Посочването мести избора само при истинско движение на мишката:
       решетката се отваря под курсора и браузърът праща събития към
       елемента отдолу, без мишката да е мръднала — това прегазваше избора
       от стрелките. */
    onItemMouseMove(index, ev) {
        const pos = `${ev.screenX}:${ev.screenY}`;
        if (this._lastPointer === undefined) {
            this._lastPointer = pos;
            return;
        }
        if (pos !== this._lastPointer) {
            this._lastPointer = pos;
            if (this.state.focus !== index) {
                this.state.focus = index;
            }
        }
    }

    onBackdropClick(ev) {
        // само празното място затваря; клик по елемент или полето — не
        const empty = ["mcp_app_grid_body", "mcp_app_grid_recent", "mcp_app_grid_head", "mcp_app_grid_menus"];
        if (ev.target === ev.currentTarget || empty.some((c) => ev.target.classList.contains(c))) {
            this.props.onClose();
        }
    }
}
