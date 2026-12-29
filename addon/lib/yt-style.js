// Private shadow roots keep player and page styling separate.
self.ZkYtStyle = `
:host{all:initial;display:block;--yellow:#ffda35;--fg:#f5f5f7;--muted:#aaaeb8;--line:#34353b;--zh:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif;font:14px/1.5 "Segoe UI",system-ui,sans-serif;color:var(--fg);text-align:left;direction:ltr;color-scheme:dark}
*{box-sizing:border-box}[hidden],:host([hidden]){display:none!important}
button,input{font:inherit;color:inherit}button{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid transparent;border-radius:7px;line-height:1.5;white-space:nowrap;background:none;cursor:pointer;padding:6px 9px;font-weight:550;letter-spacing:normal}
button:hover{background:#ffffff14;color:white}button:focus-visible,input:focus-visible,.word:focus-visible{outline:2px solid var(--yellow);outline-offset:1px}
button:disabled{opacity:.52;cursor:default}svg{display:block;width:18px;height:18px;flex:none;pointer-events:none}.gap{flex:1}.icon{padding:5px;color:#c6c7cf}.on{color:var(--yellow)!important;border-color:#ffda3540!important;background:#ffda3514!important}
.gold,.gold:hover{background:var(--yellow);color:#181709;border-color:var(--yellow)}.gold:hover{filter:brightness(1.09)}
:host([data-zk=player]){position:absolute;inset:0;z-index:56;pointer-events:none;container-type:inline-size}
.caption{display:flex;align-items:center;flex-direction:column;position:absolute;width:100%;text-align:center;bottom:max(12%,68px);text-shadow:0 1px 3px #000;margin:0;gap:5px;user-select:none}
.han,.en{pointer-events:auto;background:#07080bce;color:#fff;max-width:95%;border-radius:6px;padding:.08em .34em .14em;overflow-wrap:anywhere}
.han{touch-action:manipulation;font:700 clamp(18px,3.9cqw,63px)/1.46 var(--zh);letter-spacing:.035em}
.han.long{font-size:clamp(16px,2.65cqw,41px);max-height:4.8em;overflow:auto}
.en{font:450 clamp(13px,2cqw,31px)/1.4 "Segoe UI",sans-serif;padding:2px 8px;max-height:3.1em;overflow:auto}
.word{cursor:pointer;white-space:nowrap;display:inline-block;border-radius:4px;pointer-events:auto}
.word[data-status="1"]{box-shadow:inset 0 -2px #ffda35b3}
.word[data-status="2"]{text-decoration:underline dotted #ff8388aa;text-underline-offset:.14em}
.word.sel,.word:hover{background:#ffda3530;color:var(--yellow);box-shadow:inset 0 -2px var(--yellow)}
.word.ignored{text-decoration:none;box-shadow:none}
rt{font:500 .42em/1.4 "Segoe UI",sans-serif;letter-spacing:0;color:#eee}
.card{pointer-events:auto;position:fixed;inset:auto;margin:0;overflow:auto;overscroll-behavior:contain;width:min(350px,95vw);max-height:calc(100dvh - 18px);background:#18191cfb;border:1px solid #ffffff39;border-radius:13px;box-shadow:0 10px 30px #0007;padding:14px 15px;z-index:2147483647;font:14px/1.45 "Segoe UI",system-ui,sans-serif;color:var(--fg);text-align:left;text-shadow:none}
.cardhead,.actions,.related,.bar,.tabs,.entry,.bottom,.toolbar,.row,.search{display:flex;align-items:center;gap:7px}
.cardhead{gap:10px}.name{font:700 28px/1.25 var(--zh);overflow-wrap:anywhere}.py{color:#dddde6;font-size:16px}.play{border-radius:50%;background:#ffffff0c}
.badge{font-size:12px;color:#abc7ff;background:#769eff15;border:1px solid #769eff39;padding:2px 7px;border-radius:5px;white-space:nowrap}
.meaning{font-size:16px;margin-top:9px;font-weight:550;overflow-wrap:anywhere}.note,.more{font-size:13px;margin-top:5px;color:#b9bbc6;overflow-wrap:anywhere}.note{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.related{gap:6px;flex-wrap:wrap;margin-top:11px;font-size:12px;color:#b5b7c1}.related button,.piece{font:14px/1.55 var(--zh);background:#ffffff09;border:1px solid #ffffff19;border-radius:5px;padding:2px 6px;color:#eeeff7;white-space:normal}.related button:hover,.piece:hover{color:var(--yellow);border-color:#ffda3566}
.actions{border-top:1px solid #ffffff22;margin-top:13px;padding-top:12px;gap:6px;flex-wrap:wrap}
.actions button{flex:1;font-size:13px;padding:6px 8px;gap:3px}
.actions button:not(.gold){background:#2c2e33;border-color:#3a3b41}.actions button:hover{filter:brightness(1.22)}
.more{max-height:140px;overflow:auto}.more button{margin:4px 4px 0 0}.back{font-size:12px;color:#d4d6dc;padding:1px 0 8px}.notice{background:#191a1ef5;border-radius:8px;border:1px solid #ffffff2e;padding:8px 14px;position:absolute;left:50%;top:12px;transform:translateX(-50%);box-shadow:0 5px 13px #0004;text-align:center;font-size:14px;width:max-content;max-width:90%}
.bar,.panel{border-radius:13px;background:#191a1e;border:1px solid var(--line);color:#f8f8f9;min-width:0}
.bar{padding:8px 10px;gap:6px;flex-wrap:wrap;margin:12px 0;font-size:13px}
.bar button:not(.gold){border-color:#35373c;color:#dcdee5}.bar button:hover{color:white}.bar .logo{font-weight:800;letter-spacing:.6px;color:var(--yellow)!important;border:0!important}
.logo b{font:700 18px/1.2 var(--zh);color:white;box-shadow:inset 0 -5px #e6b800}.bar .icon{border:none!important}
.panel{display:flex;flex-direction:column;overflow:hidden;height:clamp(370px,68vh,760px);min-height:0;margin-bottom:16px}
.tabs{gap:12px;height:53px;border-bottom:1px solid var(--line);padding:0 14px;flex:none}
.tabs .tab{padding:0 1px;height:100%;font-size:15px;color:var(--muted);border-radius:0}
.tabs .active{color:white;box-shadow:inset 0 -3px var(--yellow)}.tabs button:hover{background:transparent;color:white}
.rows{min-height:0;flex:1;overflow:auto;scrollbar-width:thin;scrollbar-color:#424349 transparent;overscroll-behavior:contain}
.row{cursor:pointer;position:relative;padding:14px 11px 14px 16px;gap:12px;align-items:flex-start;border-bottom:1px solid #ffffff0d}
.row:hover{background:#ffffff07}.row.current{background:#ffda3511;box-shadow:inset 3px 0 var(--yellow)}
.stamp{font-size:12px;letter-spacing:.1px;color:#a1a3ad;font-variant-numeric:tabular-nums;padding:3px 0}
.txt{flex:1;min-width:0;overflow-wrap:anywhere;color:#f3f4f7;font:500 17px/1.5 var(--zh)}
.tr{display:block;color:#afb1bc;font:13.5px/1.4 "Segoe UI",system-ui,sans-serif;margin-top:5px}
.current .stamp,.current .txt,.marked{color:var(--yellow)}.marked svg{fill:var(--yellow)}
.bottom{height:46px;flex:none;padding:0 10px;border-top:1px solid var(--line);color:#c7c9d2;font-size:13px}
.search{border-bottom:1px solid var(--line);padding:8px}
.search input{width:100%;background:#222328;border:1px solid #44454b;padding:7px;border-radius:5px;min-width:0}
.empty{color:#babcc6;padding:24px 14px;text-align:center}
.reader{position:fixed;inset:0;max-width:none;max-height:none;width:100vw;height:100dvh;margin:0;padding:2vh max(2vw,(100vw - 1040px)/2);background:#101114fa;border:0;z-index:2147483646;pointer-events:auto;color:white}
.reader .panel{height:96dvh}.reader .txt{font-size:clamp(20px,2.3vw,29px);line-height:1.8}.reader .tr{font-size:16px}.reader .row{align-items:center;padding:15px 22px}.reader .tabs{gap:20px}
@container(max-width:600px){.caption{bottom:max(18%,42px);gap:2px}.han{font-size:clamp(16px,4.9cqw,26px)}.en{font-size:clamp(12px,3.2cqw,16px)}}
@media(max-width:640px){.bar{padding:6px;gap:3px}.bar button{font-size:12px;padding:5px}.tabs,.reader .tabs{gap:9px;padding:0 9px}.tabs .tab{font-size:14px}.row{gap:8px}.reader .row{padding:12px}}
`;
