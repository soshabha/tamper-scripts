// ==UserScript==
// @name         Chime Chat Box Translator
// @namespace    http://tampermonkey.net/
// @version      1.3
// @description  Auto-correct + translate chat box (Hindi/Roman → English) using OpenAI GPT-4o-mini API
// @author       Abhay
// @match        https://app.chime.aws/*
// @match        https://app.slack.com/client/*
// @grant        GM_xmlhttpRequest
// @connect      api.openai.com
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const OPENAI_API_KEY = "";

    let button = null;
    let targetChatBox = null;

    function findBestChatBox() {
        const nodes = Array.from(document.querySelectorAll('textarea, [contenteditable="true"]'))
            .filter(el => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
            });
        if (!nodes.length) return null;
        nodes.sort((a, b) => {
            const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
            return (rb.width * rb.height) - (ra.width * ra.height);
        });
        return nodes[0];
    }

    function placeButtonRelativeTo(chatBox) {
        if (!button) return;
        const rect = chatBox.getBoundingClientRect();
        button.style.position = 'fixed';
        button.style.top = Math.max(0, rect.top - 40) + 'px';
        button.style.left = rect.left + 'px';
    }

    function createOrUpdateButton(chatBox) {
        targetChatBox = chatBox;
        if (!button) {
            button = document.createElement('button');
            button.id = 'translate-btn';
            button.textContent = 'Delet';
            button.style.zIndex = 9999;
            button.style.backgroundColor = '#4285F4';
            button.style.color = '#fff';
            button.style.border = 'none';
            button.style.padding = '6px 12px';
            button.style.borderRadius = '6px';
            button.style.cursor = 'pointer';
            button.style.fontSize = '12px';
            button.style.boxShadow = '0 2px 6px rgba(0,0,0,0.2)';
            document.body.appendChild(button);

            button.addEventListener('click', async () => {
                const tag = targetChatBox?.tagName?.toLowerCase();
                const text =
                    tag === 'textarea'
                        ? targetChatBox.value
                        : (targetChatBox.innerText || targetChatBox.textContent || '');

                if (!text.trim()) return;

                button.disabled = true;
                const oldLabel = button.textContent;
                button.textContent = 'Working...';

                try {
                    const corrected = await autoCorrectText(text);

                    button.textContent = 'Translating...';
                    const translated = await translateText(corrected);

                    if (tag === 'textarea') {
                        targetChatBox.value = translated;
                        targetChatBox.dispatchEvent(new Event('input', { bubbles: true }));
                    } else {
                        targetChatBox.innerText = translated;
                    }
                } catch (err) {
                    console.error(err);
                    alert("Error: " + (err?.message || String(err)));
                } finally {
                    button.textContent = oldLabel;
                    button.disabled = false;
                }
            });

            window.addEventListener('scroll', () => placeButtonRelativeTo(targetChatBox), { passive: true });
            window.addEventListener('resize', () => placeButtonRelativeTo(targetChatBox));
        }
        placeButtonRelativeTo(chatBox);
    }

    function openAIRequest(messages) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: "POST",
                url: "https://api.openai.com/v1/chat/completions",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${OPENAI_API_KEY}`
                },
                data: JSON.stringify({
                    model: "gpt-4o-mini",
                    temperature: 0.2,
                    messages,
                    max_tokens: 1000
                }),
                onload: (res) => {
                    try {
                        const data = JSON.parse(res.responseText || '{}');
                        if (res.status !== 200) return reject(new Error(data?.error?.message || `HTTP ${res.status}`));
                        const content = data?.choices?.[0]?.message?.content;
                        if (!content) return reject(new Error("Invalid API response"));
                        resolve(content.trim());
                    } catch (e) { reject(e); }
                },
                onerror: (err) => reject(new Error(`Network error: ${err?.error || 'unknown'}`))
            });
        });
    }

    // Step 1: Auto correct the raw text
    async function autoCorrectText(input) {
        return await openAIRequest([
            { role: "system", content: "Fix spelling, grammar, and Roman Hindi mistakes. Do not translate. Only clean and correct the text." },
            { role: "user", content: input }
        ]);
    }

    // Step 2: Translate and polish
    async function translateText(input) {
        return await openAIRequest([
            {
                role: "system", content: `
Translate the user's text into natural English.

Rules:
- Capitalize operational terms: Non-Sort, Inbound, Outbound, Backlog, SLA, etc.
- When message is operational, use formal corporate Amazon communication tone.
- When message is casual, translate into friendly, natural casual English.
- Maintain meaning, context, urgency, and intent.
- Translate ANY content provided (informal, personal, jokes, slang, etc.).
- Never refuse translation.
- Do NOT add extra context not provided by the user.
- Do NOT add greetings like "Dear Team" if the user writes "bhai" or "team".
- Preserve greeting exactly as written.
- Do not infer politeness unless explicitly present.
- If the input English contains grammatical mistakes, incorrect word choice, or awkward phrasing, improve and correct it.
- For slang like "bhai", translate to slang equivalent like "bro".
- Return only the translated and improved message.
`
            },
            { role: "user", content: input }
        ]);
    }

    function monitorChatBox() {
        const box = findBestChatBox();
        if (box && box !== targetChatBox) createOrUpdateButton(box);
    }

    const observer = new MutationObserver(monitorChatBox);
    observer.observe(document.body, { childList: true, subtree: true });
    setInterval(monitorChatBox, 2000);

    monitorChatBox();
})();
