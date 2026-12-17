import { BROWSER_ADAPTER_LIMITS } from "../../../shared/constants/browser-adapter-limits.constant.js";
const CLIPBOARD_TITLE_MAX_CHARS=60;
const utf8Encoder=typeof TextEncoder!=="undefined"?new TextEncoder():null;
const measureTextBytes=(candidateText)=>{
if(utf8Encoder){
return utf8Encoder.encode(candidateText).length;
}
return candidateText.length;
};
export const truncateClipboardText=(rawText)=>{
if(!rawText.trim()){
return{normalizedText:"",truncated:false};
}
const maxBytes=BROWSER_ADAPTER_LIMITS.maxClipboardBytes;
if(measureTextBytes(rawText)<=maxBytes){
return{normalizedText:rawText,truncated:false};
}
let lowBound=0;
let highBound=Math.min(rawText.length,maxBytes);
while(lowBound<highBound){
const midPoint = Math.ceil((lowBound + highBound) / 2);
if(measureTextBytes(rawText.slice(0,midPoint))<=maxBytes){
lowBound=midPoint;
}
else{
highBound=midPoint - 1;
}
}
let safeText=rawText.slice(0,lowBound);
if(safeText.length>0){
const lastCharCode=safeText.charCodeAt(safeText.length - 1);
if(lastCharCode>=0xd800&&lastCharCode<=0xdbff){
safeText=safeText.slice(0,-1);
}
}
return{normalizedText:safeText,truncated:true};
};
export const buildClipboardTitle=(textContent)=>{
const lines = textContent.split(/\r?\n/);
const firstLine=lines.find((lineText)=>lineText.trim().length>0)??textContent;
return firstLine.trim().slice(0,CLIPBOARD_TITLE_MAX_CHARS);
};
export const inferClipboardEntryTag=(textContent)=>{
const trimmedText=textContent.trim();
if (/^https?:\/\//i.test(trimmedText)) {
return "Link";
}
if(trimmedText.startsWith("{")||trimmedText.startsWith("[")){
return "JSON";
}
if(trimmedText.includes("function ")||
trimmedText.includes("const ")||
trimmedText.includes("=>")||
trimmedText.includes("import ")){
return "Código";
}
if(trimmedText.includes("\n")){
return "Texto";
}
return "Nota";
};
export const normalizeStoredClipboardEntry=(candidate)=>{
if(!candidate||typeof candidate!=="object"||Array.isArray(candidate)){
return null;
}
const record=candidate;
if(typeof record.id!=="string"||typeof record.text!=="string"||!record.text.trim()){
return null;
}
const sourceEvent=record.sourceEvent;
const resolvedSource=sourceEvent==="copy"||
sourceEvent==="cut"||
sourceEvent==="paste"||
sourceEvent==="internal"||
sourceEvent==="manual"
?sourceEvent
:"copy";
return{
id:record.id,
text:record.text,
title:typeof record.title==="string"&&record.title.trim()
?record.title
:buildClipboardTitle(record.text),
tag:typeof record.tag==="string"&&record.tag.trim()
?record.tag
:inferClipboardEntryTag(record.text),
sourceEvent:resolvedSource,
sourceUrl:typeof record.sourceUrl==="string"?record.sourceUrl:"",
tabId:typeof record.tabId==="number"?record.tabId:null,
createdAt:typeof record.createdAt==="number"?record.createdAt:Date.now(),
favorite:Boolean(record.favorite),
truncated:Boolean(record.truncated),
};
};
export const mergeClipboardCaptureBatch=(currentEntries,captureInputs)=>{
let mergedEntries=currentEntries.slice();
const baseTimestamp=Date.now();
captureInputs.forEach((captureInput,batchIndex)=>{
const{normalizedText,truncated}=truncateClipboardText(captureInput.text);
if(!normalizedText){
return;
}
const existingMatch=mergedEntries.find((entry)=>entry.text===normalizedText);
mergedEntries=mergedEntries.filter((entry)=>entry.text!==normalizedText);
mergedEntries.unshift({
id:existingMatch?.id??
`clip-${baseTimestamp}-${batchIndex}-${Math.random().toString(36).slice(2, 7)}`,
text:normalizedText,
title:buildClipboardTitle(normalizedText),
tag:inferClipboardEntryTag(normalizedText),
sourceEvent:captureInput.sourceEvent,
sourceUrl:captureInput.sourceUrl??existingMatch?.sourceUrl??"",
tabId:captureInput.tabId!==undefined?captureInput.tabId:null,
createdAt:baseTimestamp + batchIndex,
favorite:existingMatch?.favorite??false,
truncated,
});
});
return mergedEntries.slice(0,BROWSER_ADAPTER_LIMITS.maxClipboardItems);
};
