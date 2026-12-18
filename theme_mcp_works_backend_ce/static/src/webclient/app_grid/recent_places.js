/** @odoo-module **/
// Copyright 2026 Rosen Vladimirov <vladimirov.rosen@gmail.com>
// License LGPL-3.0 or later (https://www.gnu.org/licenses/lgpl).

import { browser } from "@web/core/browser/browser";
import { registry } from "@web/core/registry";
import { session } from "@web/session";
import { user } from "@web/core/user";

/* Регистърът на последните места — в браузъра, по база и потребител.

   Всяко показано действие (ACTION_MANAGER:UI-UPDATED) се вписва най-отпред:
   адрес, заглавие от пътечката, приложение и час. Списъкът (до MAX места)
   живее в localStorage и оцелява презареждане. Картината на мястото е
   статично копие на .o_action_manager — то стои само в паметта на таба
   (DOM не се сериализира: обем и чуждо съдържание), затова след
   презареждане старите места се показват с иконата на приложението си,
   докато не бъдат посетени отново. */

const MAX = 8;
// данните на изгледа се зареждат след монтирането — снимката чака малко
const SNAPSHOT_DELAY = 700;

function storageKey() {
    return `mcp_recent_places:${session.db || ""}:${user.userId || 0}`;
}

function placeKey(href) {
    // адресът без хоста — същото място с друг #/?debug не е ново място
    const url = new URL(href, browser.location.origin);
    url.searchParams.delete("debug");
    return url.pathname + url.search;
}

/* Мъртво копие на работната площ: без id-та (да не се бият с оригинала),
   без autofocus, inert; canvas-ите (графиките) се прерисуват, защото
   cloneNode ги дава празни. */
export function cloneLive(src) {
    const clone = src.cloneNode(true);
    clone.removeAttribute("id");
    clone.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    clone.querySelectorAll("[autofocus]").forEach((el) => el.removeAttribute("autofocus"));
    clone.setAttribute("inert", "");
    clone.setAttribute("aria-hidden", "true");
    const srcCanvases = src.querySelectorAll("canvas");
    clone.querySelectorAll("canvas").forEach((canvas, i) => {
        try {
            canvas.getContext("2d").drawImage(srcCanvases[i], 0, 0);
        } catch {
            // чужд или webgl canvas — остава празен, не е повод за грешка
        }
    });
    return clone;
}

export const recentPlacesService = {
    dependencies: ["menu", "action"],

    start(env, { menu, action }) {
        const snapshots = new Map(); // key → {node, width, height}
        let places = [];
        try {
            places = JSON.parse(browser.localStorage.getItem(storageKey()) || "[]");
            if (!Array.isArray(places)) {
                places = [];
            }
        } catch {
            places = [];
        }
        let timer = null;

        function save() {
            try {
                browser.localStorage.setItem(storageKey(), JSON.stringify(places));
            } catch {
                // пълно хранилище или частен режим — регистърът остава в паметта
            }
        }

        function manager() {
            return document.querySelector(".o_web_client > .o_action_manager");
        }

        function currentTitle() {
            const crumbs = [...document.querySelectorAll(".o_breadcrumb .breadcrumb-item, .o_breadcrumb .active")]
                .map((el) => el.textContent.trim())
                .filter(Boolean);
            return crumbs.at(-1) || "";
        }

        /* Приложението на мястото: по действието на екрана — менюто със
           същия actionID дава своето appID. menu.getCurrentApp() не стига:
           при преход по адрес, пътечка или бутон Odoo 19 не го сменя и
           всички места излизаха под последното избрано от менюто приложение. */
        function currentApp() {
            const act = action.currentController?.action;
            if (act?.id) {
                const hit = menu.getAll().find((m) => m.actionID === act.id && m.id !== "root");
                if (hit && hit.appID) {
                    return menu.getMenu(hit.appID);
                }
            }
            /* Действието не е на меню (CRM влиза през сървърно действие,
               „Трансфери“ от обзора на склада): модулът от xml_id-то на
               действието към приложението от същия модул. */
            const module = (act?.xml_id || "").split(".")[0];
            if (module) {
                const app = menu.getApps().find((a) => (a.xmlid || "").split(".")[0] === module);
                if (app) {
                    return app;
                }
            }
            return menu.getCurrentApp();
        }

        /* Вписва текущото място най-отпред и снима площта. Празният работен
           плот на темата и площ без действие не са място. */
        function record() {
            const src = manager();
            if (!src || !src.firstElementChild || document.querySelector(".mcp_empty_desktop")) {
                return null;
            }
            const key = placeKey(browser.location.href);
            const app = currentApp();
            const entry = {
                key,
                url: key,
                title: currentTitle() || (app && app.name) || document.title,
                appId: app ? app.id : null,
                time: Date.now(),
            };
            places = [entry, ...places.filter((p) => p.key !== key)].slice(0, MAX);
            const rect = src.getBoundingClientRect();
            if (rect.width && rect.height) {
                snapshots.set(key, { node: cloneLive(src), width: rect.width, height: rect.height });
            }
            for (const k of snapshots.keys()) {
                if (!places.some((p) => p.key === k)) {
                    snapshots.delete(k);
                }
            }
            save();
            return entry;
        }

        env.bus.addEventListener("ACTION_MANAGER:UI-UPDATED", () => {
            browser.clearTimeout(timer);
            timer = browser.setTimeout(record, SNAPSHOT_DELAY);
        });

        return {
            MAX,
            /** Вписва/опреснява текущото място веднага (решетката се отваря). */
            refresh() {
                browser.clearTimeout(timer);
                return record();
            },
            /** Местата, най-новото първо; `current` е ключът на текущото. */
            list() {
                return places.map((p) => ({ ...p, snapshot: snapshots.get(p.key) || null }));
            },
            currentKey() {
                return placeKey(browser.location.href);
            },
            forget(key) {
                places = places.filter((p) => p.key !== key);
                snapshots.delete(key);
                save();
            },
        };
    },
};

registry.category("services").add("mcp_recent_places", recentPlacesService);
