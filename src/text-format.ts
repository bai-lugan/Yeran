export type EditingMode='markdown'|'text'
export type TextEncoding='utf8'|'utf16le'|'utf16be'
export const TEXT_EXTENSIONS=['txt','text','log','csv','tsv','json','jsonc','jsonl','yaml','yml','xml','html','htm','css','scss','less','js','jsx','mjs','cjs','ts','tsx','py','pyw','bat','cmd','ps1','psm1','psd1','sh','bash','zsh','ksh','fish','ini','cfg','conf','config','toml','properties','env','gitignore','gitattributes','editorconfig','rst','tex','sql','c','h','cpp','hpp','cs','go','rs','java','rb','php','swift','kt','kts','vue','svelte']
export function editingMode(path?:string|null):EditingMode{return !path||/\.(md|markdown|textpack|tetpack|textbundle)[\\/]?$/i.test(path)?'markdown':'text'}
export function listedTextFile(name:string){return !name.replace(/^\./,'').includes('.')||TEXT_EXTENSIONS.includes(name.split('.').pop()!.toLowerCase())||/^\.env(?:\.|$)/i.test(name)}
export function textEncoding(value:unknown):TextEncoding{return value==='utf16le'||value==='utf16be'?value:'utf8'}
