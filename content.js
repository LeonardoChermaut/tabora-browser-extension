"use strict";
(()=>{
const CUSTOM_TEXT_DEFAULT_LIMIT=200;
const clampCustomizationText=(rawText,limit=CUSTOM_TEXT_DEFAULT_LIMIT)=>rawText.slice(0,limit);
const composeCustomizedTitle=(rule,originalTitle)=>{
const baseTitle=rule.replacement?rule.replacement:originalTitle;
return `${rule.prefix}${baseTitle}${rule.suffix}`.trim();
};
const normalizeTitleRule=(rawRule)=>{
if(!rawRule||typeof rawRule!=="object"){
return null;
}
const candidate=rawRule;
const prefix=typeof candidate.prefix==="string"?clampCustomizationText(candidate.prefix,60):"";
const replacement=typeof candidate.replacement==="string"
?clampCustomizationText(candidate.replacement,CUSTOM_TEXT_DEFAULT_LIMIT)
:"";
const suffix=typeof candidate.suffix==="string"?clampCustomizationText(candidate.suffix,60):"";
if(!prefix&&!replacement&&!suffix){
return null;
}
return{prefix,replacement,suffix};
};
const normalizeCustomizationApplyPayload=(rawPayload)=>{
const candidate=(rawPayload&&typeof rawPayload==="object"?rawPayload:{});
return{
title:normalizeTitleRule(candidate.title),
faviconDataUri:typeof candidate.faviconDataUri==="string"&&candidate.faviconDataUri.trim().length>0
?candidate.faviconDataUri.trim()
:null,
originalTitle:typeof candidate.originalTitle==="string"&&candidate.originalTitle.trim().length>0
?clampCustomizationText(candidate.originalTitle,300)
:null,
originalFaviconUrl:typeof candidate.originalFaviconUrl==="string"&&
candidate.originalFaviconUrl.trim().length>0
?candidate.originalFaviconUrl.trim().slice(0,4096)
:null,
enforceOnPageChange:candidate.enforceOnPageChange!==false,
};
};
const hasActiveCustomizationRule=(apply)=>apply.title!==null||apply.faviconDataUri!==null;
const isContentRuntimeAlive=()=>typeof chrome!=="undefined"&&Boolean(chrome.runtime?.id);
const sendRuntimeMessageSafe=(messagePayload)=>{
if(!isContentRuntimeAlive()||!chrome.runtime?.sendMessage){
return;
}
try{
chrome.runtime.sendMessage(messagePayload,()=>{
void chrome.runtime?.lastError;
});
}
catch{}
};
const fetchInitialCustomization=async(href)=>{
if(!isContentRuntimeAlive()||!chrome.runtime?.sendMessage){
return null;
}
return new Promise((resolve)=>{
try{
chrome.runtime.sendMessage({type:"CONTENT_GET_CUSTOMIZATION",payload:{href}},(rawResponse)=>{
if(chrome.runtime?.lastError){
resolve(null);
return;
}
const typed=rawResponse;
if(typed?.ok&&typed.payload){
resolve(normalizeCustomizationApplyPayload(typed.payload));
return;
}
resolve(null);
});
}
catch{
resolve(null);
}
});
};
const requestFloatingReturnToPopup=()=>{
sendRuntimeMessageSafe({type:"CONTENT_FLOATING_RETURN_TO_POPUP",payload:{}});
};
const subscribeContentWorkerCommands=(dispatcher)=>{
if(typeof chrome==="undefined"||!chrome.runtime?.onMessage){
return()=>{};
}
const listener=(rawMessage,_sender,sendResponse)=>{
const typed=(rawMessage&&typeof rawMessage==="object"?rawMessage:{});
const commandType=typeof typed.type==="string"?typed.type:"";
if(!commandType){
return false;
}
return dispatcher(commandType,typed.payload,sendResponse);
};
chrome.runtime.onMessage.addListener(listener);
return()=>{
chrome.runtime?.onMessage?.removeListener(listener);
};
};
const DOM_ENFORCE_DEBOUNCE_MS=80;
class CustomizationDomObserver{
documentRef;
onMutationEnforce;
observer=null;
debounceTimer=null;
isApplyingLocally=false;
constructor(documentRef,onMutationEnforce){
this.documentRef=documentRef;
this.onMutationEnforce=onMutationEnforce;
}
runGuarded=(operation)=>{
this.isApplyingLocally=true;
try{
operation();
}
finally{
this.isApplyingLocally=false;
}
};
start=()=>{
if(this.observer||typeof MutationObserver==="undefined"){
return;
}
const targetNode=this.documentRef.head||this.documentRef.documentElement;
if(!targetNode){
return;
}
this.observer=new MutationObserver(()=>{
if(this.isApplyingLocally){
return;
}
if(this.debounceTimer!==null){
clearTimeout(this.debounceTimer);
}
this.debounceTimer=setTimeout(()=>{
this.debounceTimer=null;
this.onMutationEnforce();
},DOM_ENFORCE_DEBOUNCE_MS);
});
this.observer.observe(targetNode,{
childList:true,
subtree:true,
attributes:true,
characterData:true,
});
};
stop=()=>{
if(this.debounceTimer!==null){
clearTimeout(this.debounceTimer);
this.debounceTimer=null;
}
if(this.observer){
this.observer.disconnect();
this.observer=null;
}
};
}
const FAVICON_LINK_SELECTOR='link[rel~="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]';
const OWNED_FAVICON_ATTR="data-tabora-owned";
const DATA_IMAGE_FAVICON_PREFIX="data:image/";
const getOwnedFaviconElements = (documentRef) => Array.from(documentRef.querySelectorAll(`link[${OWNED_FAVICON_ATTR}="1"]`));
const getPageFaviconLinks=(documentRef)=>Array.from(documentRef.querySelectorAll(FAVICON_LINK_SELECTOR)).filter((linkElement)=>linkElement.getAttribute(OWNED_FAVICON_ATTR)!=="1");
const captureOriginalFaviconLinks=(documentRef)=>getPageFaviconLinks(documentRef)
.map((linkElement)=>({
rel:linkElement.getAttribute("rel")||"icon",
type:linkElement.getAttribute("type"),
sizes:linkElement.getAttribute("sizes"),
href:linkElement.href||linkElement.getAttribute("href")||"",
}))
.filter((entry)=>entry.href.length>0&&!entry.href.startsWith(DATA_IMAGE_FAVICON_PREFIX));
const extractPrimaryOriginalFaviconUrl=(documentRef,windowRef,capturedLinks)=>{
const firstCaptured=capturedLinks[0]?.href;
if(firstCaptured&&!firstCaptured.startsWith(DATA_IMAGE_FAVICON_PREFIX)){
return firstCaptured;
}
const origin=windowRef.location?.origin??"";
if(origin.startsWith("http://")||origin.startsWith("https://")){
return `${origin}/favicon.ico`;
}
const headIcon=documentRef.querySelector(FAVICON_LINK_SELECTOR);
const href=headIcon?.href||"";
return href&&!href.startsWith(DATA_IMAGE_FAVICON_PREFIX)?href:null;
};
const ensureOwnedFaviconLinks=(documentRef,faviconDataUri)=>{
const headTarget=documentRef.head||documentRef.documentElement;
if(!headTarget){
return false;
}
for(const pageLink of getPageFaviconLinks(documentRef)){
pageLink.remove();
}
const existingOwned=getOwnedFaviconElements(documentRef);
if(existingOwned.length>0){
let changed=false;
for(const ownedLink of existingOwned){
if(ownedLink.getAttribute("href")!==faviconDataUri){
ownedLink.setAttribute("href",faviconDataUri);
changed=true;
}
if(!headTarget.contains(ownedLink)){
headTarget.appendChild(ownedLink);
changed=true;
}
}
return changed;
}
const relVariants=["icon","shortcut icon"];
for(const relName of relVariants){
const ownedElement=documentRef.createElement("link");
ownedElement.setAttribute(OWNED_FAVICON_ATTR,"1");
ownedElement.setAttribute("rel",relName);
ownedElement.setAttribute("href",faviconDataUri);
headTarget.appendChild(ownedElement);
}
return true;
};
const restoreFaviconLinksToHead=(documentRef,capturedLinks,fallbackUrl)=>{
for(const ownedElement of getOwnedFaviconElements(documentRef)){
ownedElement.remove();
}
const headTarget=documentRef.head||documentRef.documentElement;
if(!headTarget){
return;
}
const fallbackList=fallbackUrl?[{rel:"icon",type:null,sizes:null,href:fallbackUrl}]:[];
const linksToRestore=capturedLinks.length>0?capturedLinks:fallbackList;
for(const linkSpec of linksToRestore){
const restoredElement=documentRef.createElement("link");
restoredElement.setAttribute("rel",linkSpec.rel);
if(linkSpec.type){
restoredElement.setAttribute("type",linkSpec.type);
}
if(linkSpec.sizes){
restoredElement.setAttribute("sizes",linkSpec.sizes);
}
restoredElement.setAttribute("href",linkSpec.href);
headTarget.appendChild(restoredElement);
}
};
class FaviconManager{
documentRef;
windowRef;
activeFaviconDataUri=null;
capturedOriginalLinks=[];
originalFaviconUrl=null;
constructor(documentRef,windowRef){
this.documentRef=documentRef;
this.windowRef=windowRef;
}
captureCurrentOriginal=()=>{
if(!this.activeFaviconDataUri){
this.capturedOriginalLinks=captureOriginalFaviconLinks(this.documentRef);
this.originalFaviconUrl=extractPrimaryOriginalFaviconUrl(this.documentRef,this.windowRef,this.capturedOriginalLinks);
}
return this.originalFaviconUrl;
};
getOriginalFaviconUrl=()=>this.originalFaviconUrl;
hasActiveFavicon=()=>this.activeFaviconDataUri!==null;
applyFavicon=(faviconDataUri,explicitOriginalFaviconUrl)=>{
if(!this.activeFaviconDataUri){
this.captureCurrentOriginal();
}
if(explicitOriginalFaviconUrl&&!this.activeFaviconDataUri){
this.originalFaviconUrl=explicitOriginalFaviconUrl;
}
this.activeFaviconDataUri=faviconDataUri;
if(!faviconDataUri){
return;
}
ensureOwnedFaviconLinks(this.documentRef,faviconDataUri);
};
enforce=()=>{
if(!this.activeFaviconDataUri){
return;
}
ensureOwnedFaviconLinks(this.documentRef,this.activeFaviconDataUri);
};
restore=(explicitOriginalFaviconUrl)=>{
const fallbackUrl=this.originalFaviconUrl??explicitOriginalFaviconUrl;
this.activeFaviconDataUri=null;
restoreFaviconLinksToHead(this.documentRef,this.capturedOriginalLinks,fallbackUrl);
};
cleanupOwnedLinks=()=>{
for(const ownedLink of getOwnedFaviconElements(this.documentRef)){
ownedLink.remove();
}
};
}
class OriginalMetaReporter{
sendReport;
lastReportedTitleKey="";
lastReportedFaviconKey="";
constructor(sendReport){
this.sendReport=sendReport;
}
reportTitle=(targetUrl,originalTitle)=>{
if(!targetUrl||!originalTitle||!originalTitle.trim()){
return;
}
const cacheKey = `${targetUrl}::${originalTitle}`;
if(cacheKey===this.lastReportedTitleKey){
return;
}
this.lastReportedTitleKey=cacheKey;
this.sendReport({
type:"CONTENT_REPORT_ORIGINAL_TITLE",
payload:{url:targetUrl,originalTitle:originalTitle.slice(0,300)},
});
};
reportFavicon=(targetUrl,originalFaviconUrl)=>{
if(!targetUrl||
!originalFaviconUrl||
!originalFaviconUrl.trim()||
originalFaviconUrl.startsWith("data:image/")){
return;
}
const cacheKey = `${targetUrl}::${originalFaviconUrl}`;
if(cacheKey===this.lastReportedFaviconKey){
return;
}
this.lastReportedFaviconKey=cacheKey;
this.sendReport({
type:"CONTENT_REPORT_ORIGINAL_FAVICON",
payload:{url:targetUrl,originalFaviconUrl:originalFaviconUrl.slice(0,4096)},
});
};
}
const SPA_POLL_INTERVAL_MS=600;
class SameDocumentNavigationWatcher{
windowRef;
onUrlChanged;
lastKnownHref;
originalPushState=null;
originalReplaceState=null;
pollTimer=null;
isStarted=false;
constructor(windowRef,onUrlChanged){
this.windowRef=windowRef;
this.onUrlChanged=onUrlChanged;
this.lastKnownHref=windowRef.location?.href??"";
}
checkHrefChange=()=>{
const currentHref=this.windowRef.location?.href??"";
if(!currentHref||currentHref===this.lastKnownHref){
return;
}
this.lastKnownHref=currentHref;
this.onUrlChanged(currentHref);
};
start=()=>{
if(this.isStarted){
return;
}
this.isStarted=true;
const historyApi=this.windowRef.history;
if(historyApi&&typeof historyApi.pushState==="function"){
this.originalPushState=historyApi.pushState;
historyApi.pushState=new Proxy(historyApi.pushState,{
apply:(target,thisArg,argList)=>{
const outcome=Reflect.apply(target,thisArg,argList);
this.checkHrefChange();
return outcome;
},
});
}
if(historyApi&&typeof historyApi.replaceState==="function"){
this.originalReplaceState=historyApi.replaceState;
historyApi.replaceState=new Proxy(historyApi.replaceState,{
apply:(target,thisArg,argList)=>{
const outcome=Reflect.apply(target,thisArg,argList);
this.checkHrefChange();
return outcome;
},
});
}
this.windowRef.addEventListener("popstate",this.checkHrefChange);
this.windowRef.addEventListener("hashchange",this.checkHrefChange);
this.pollTimer=setInterval(this.checkHrefChange,SPA_POLL_INTERVAL_MS);
};
teardown=()=>{
if(!this.isStarted){
return;
}
this.isStarted=false;
if(this.pollTimer!==null){
clearInterval(this.pollTimer);
this.pollTimer=null;
}
this.windowRef.removeEventListener("popstate",this.checkHrefChange);
this.windowRef.removeEventListener("hashchange",this.checkHrefChange);
if(this.originalPushState){
this.windowRef.history.pushState=this.originalPushState;
this.originalPushState=null;
}
if(this.originalReplaceState){
this.windowRef.history.replaceState=this.originalReplaceState;
this.originalReplaceState=null;
}
};
}
class TitleManager{
documentRef;
activeRule=null;
originalTitle=null;
lastAppliedTitle=null;
constructor(documentRef){
this.documentRef=documentRef;
}
captureCurrentOriginal=()=>{
if(!this.activeRule){
this.originalTitle=this.documentRef.title||"";
}
return this.originalTitle??this.documentRef.title??"";
};
getOriginalTitle=()=>this.originalTitle;
hasActiveRule=()=>this.activeRule!==null;
applyRule=(rule,explicitOriginalTitle)=>{
if(this.originalTitle===null&&!this.activeRule){
this.originalTitle=explicitOriginalTitle??this.documentRef.title??"";
}
else if(explicitOriginalTitle&&!this.activeRule){
this.originalTitle=explicitOriginalTitle;
}
this.activeRule=rule;
if(!rule){
this.lastAppliedTitle=null;
return;
}
const baseTitle=this.originalTitle??this.documentRef.title??"";
const composed=composeCustomizedTitle(rule,baseTitle);
this.lastAppliedTitle=composed;
if(composed&&this.documentRef.title!==composed){
this.documentRef.title=composed;
}
};
enforce=()=>{
if(!this.activeRule){
return;
}
const currentTitle=this.documentRef.title??"";
if(this.lastAppliedTitle!==null&&currentTitle!==this.lastAppliedTitle){
this.originalTitle=currentTitle;
}
const composed=composeCustomizedTitle(this.activeRule,this.originalTitle??"");
this.lastAppliedTitle=composed;
if(composed&&this.documentRef.title!==composed){
this.documentRef.title=composed;
}
};
restore=(fallbackOriginalTitle)=>{
const targetTitle=this.originalTitle??fallbackOriginalTitle;
this.activeRule=null;
this.lastAppliedTitle=null;
if(targetTitle!==null&&this.documentRef.title!==targetTitle){
this.documentRef.title=targetTitle;
}
};
}
const EARLY_REENFORCE_DELAYS_MS=[180,750];
class CustomizationSession{
documentRef;
windowRef;
titleManager;
faviconManager;
domObserver;
navigationWatcher;
metaReporter;
enforceOnPageChange=true;
refreshTimers=[];
constructor(documentRef,windowRef){
this.documentRef=documentRef;
this.windowRef=windowRef;
this.titleManager=new TitleManager(documentRef);
this.faviconManager=new FaviconManager(documentRef,windowRef);
this.domObserver=new CustomizationDomObserver(documentRef,()=>this.enforceActive());
this.navigationWatcher=new SameDocumentNavigationWatcher(windowRef,()=>void this.refreshFromWorker());
this.metaReporter=new OriginalMetaReporter((message)=>sendRuntimeMessageSafe(message));
}
reportCurrentOriginals=()=>{
const href=this.windowRef.location?.href??"";
const originalTitle=this.titleManager.captureCurrentOriginal();
const originalFaviconUrl=this.faviconManager.captureCurrentOriginal();
this.metaReporter.reportTitle(href,originalTitle);
this.metaReporter.reportFavicon(href,originalFaviconUrl);
};
enforceActive=()=>{
if(!this.enforceOnPageChange){
return;
}
this.domObserver.runGuarded(()=>{
this.titleManager.enforce();
this.faviconManager.enforce();
});
};
applyNormalized=(apply)=>{
this.enforceOnPageChange=apply.enforceOnPageChange!==false;
const originalTitle=apply.originalTitle??null;
const originalFaviconUrl=apply.originalFaviconUrl??null;
this.domObserver.runGuarded(()=>{
if(apply.title){
this.titleManager.applyRule(apply.title,originalTitle);
}
else if(originalTitle!==null&&this.titleManager.hasActiveRule()){
this.titleManager.restore(originalTitle);
}
if(apply.faviconDataUri){
this.faviconManager.applyFavicon(apply.faviconDataUri,originalFaviconUrl);
}
else if(this.faviconManager.hasActiveFavicon()){
this.faviconManager.restore(originalFaviconUrl);
}
});
if(hasActiveCustomizationRule(apply)&&this.enforceOnPageChange){
this.domObserver.start();
}
else if(!this.titleManager.hasActiveRule()&&!this.faviconManager.hasActiveFavicon()){
this.domObserver.stop();
}
};
applyRawPayload=(rawPayload)=>{
const normalized=normalizeCustomizationApplyPayload(rawPayload);
this.applyNormalized(normalized);
};
refreshFromWorker=async()=>{
this.reportCurrentOriginals();
const href=this.windowRef.location?.href??"";
if(!href){
return;
}
const storedApply=await fetchInitialCustomization(href);
if(storedApply&&hasActiveCustomizationRule(storedApply)){
this.applyNormalized(storedApply);
}
};
handleDomContentLoaded=()=>{
this.reportCurrentOriginals();
this.enforceActive();
};
start=()=>{
this.faviconManager.cleanupOwnedLinks();
this.reportCurrentOriginals();
void this.refreshFromWorker();
this.navigationWatcher.start();
if(this.documentRef.readyState==="loading"){
this.documentRef.addEventListener("DOMContentLoaded",this.handleDomContentLoaded);
}
for(const delayMs of EARLY_REENFORCE_DELAYS_MS){
const timerId=setTimeout(()=>{
this.reportCurrentOriginals();
this.enforceActive();
},delayMs);
this.refreshTimers.push(timerId);
}
};
teardown=()=>{
for(const timerId of this.refreshTimers){
clearTimeout(timerId);
}
this.refreshTimers=[];
this.documentRef.removeEventListener("DOMContentLoaded",this.handleDomContentLoaded);
this.domObserver.stop();
this.navigationWatcher.teardown();
};
}
const extractClipboardEventText=(documentRef,windowRef,event,eventType)=>{
const fromClipboardData=event.clipboardData?.getData("text/plain")??"";
if(fromClipboardData.trim()){
return fromClipboardData;
}
if(eventType==="paste"){
return "";
}
const candidateElement=event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement
?event.target
:documentRef.activeElement;
if(candidateElement instanceof HTMLInputElement||
candidateElement instanceof HTMLTextAreaElement){
const startOffset=candidateElement.selectionStart??0;
const endOffset=candidateElement.selectionEnd??0;
if(endOffset>startOffset){
return candidateElement.value.slice(startOffset,endOffset);
}
}
return windowRef.getSelection()?.toString()??"";
};
const SENSITIVE_AUTOCOMPLETE_TOKENS=new Set([
"current-password",
"new-password",
"one-time-code",
"cc-number",
"cc-csc",
"cc-exp",
"cc-exp-month",
"cc-exp-year",
]);
const isSensitiveElement=(candidate)=>{
if(!candidate){
return false;
}
if(candidate.closest("[data-sensitive], [data-clipboard-ignore], input[type='password']")){
return true;
}
if(candidate instanceof HTMLInputElement){
const inputType=(candidate.getAttribute("type")??candidate.type??"").toLowerCase();
if(inputType==="password"){
return true;
}
}
if((candidate instanceof HTMLInputElement||candidate instanceof HTMLTextAreaElement)&&
candidate.getAttribute("aria-hidden")==="true"){
return true;
}
const autocompleteAttribute=(candidate.getAttribute("autocomplete")??"").toLowerCase();
if(autocompleteAttribute){
const tokens = autocompleteAttribute.split(/\s+/);
if(tokens.some((token)=>SENSITIVE_AUTOCOMPLETE_TOKENS.has(token))){
return true;
}
}
return false;
};
const isSensitiveClipboardEvent=(documentRef,event)=>{
const targetElement=event.target instanceof Element?event.target:null;
const activeElement=documentRef.activeElement instanceof Element?documentRef.activeElement:null;
return isSensitiveElement(targetElement)||isSensitiveElement(activeElement);
};
const CLIPBOARD_CAPTURE_DEBOUNCE_MS=150;
const CLIPBOARD_MAX_CHARS=16384;
const registerClipboardCapture=({documentRef,windowRef,isRuntimeAlive,sendClipboardEvent,})=>{
let captureTimer=null;
const scheduleCapture=(eventType,event)=>{
if(!isRuntimeAlive()||isSensitiveClipboardEvent(documentRef,event)){
return;
}
const rawText=extractClipboardEventText(documentRef,windowRef,event,eventType);
if(!rawText.trim()){
return;
}
const boundedText=rawText.slice(0,CLIPBOARD_MAX_CHARS);
const sourceUrl=windowRef.location.href;
if(captureTimer!==null){
clearTimeout(captureTimer);
}
captureTimer=setTimeout(()=>{
captureTimer=null;
if(isRuntimeAlive()){
sendClipboardEvent({text:boundedText,sourceEvent:eventType,sourceUrl});
}
},CLIPBOARD_CAPTURE_DEBOUNCE_MS);
};
const onCopy=(event)=>scheduleCapture("copy",event);
const onCut=(event)=>scheduleCapture("cut",event);
const onPaste=(event)=>scheduleCapture("paste",event);
documentRef.addEventListener("copy",onCopy,{capture:true,passive:true});
documentRef.addEventListener("cut",onCut,{capture:true,passive:true});
documentRef.addEventListener("paste",onPaste,{capture:true,passive:true});
return()=>{
if(captureTimer!==null){
clearTimeout(captureTimer);
captureTimer=null;
}
documentRef.removeEventListener("copy",onCopy,{capture:true});
documentRef.removeEventListener("cut",onCut,{capture:true});
documentRef.removeEventListener("paste",onPaste,{capture:true});
};
};
const DEFAULT_FLOATING_SIZE={
width:460,
height:600,
};
const MIN_FLOATING_SIZE={
width:360,
height:420,
};
const VIEWPORT_MARGIN=16;
const FLOATING_HANDSHAKE_SOURCE="tabora-floating-iframe";
const FLOATING_HANDSHAKE_TYPE="READY";
const FLOATING_EMBEDDED_POPUP_PATH="popup.html?mode=floating&embedded=1";
const clampNumber=(num,minBound,maxBound)=>Math.min(Math.max(num,minBound),Math.max(minBound,maxBound));
const createDefaultFloatingRect=(viewportWidth,viewportHeight)=>{
const usableWidth=Math.max(viewportWidth - VIEWPORT_MARGIN * 2,MIN_FLOATING_SIZE.width);
const usableHeight=Math.max(viewportHeight - VIEWPORT_MARGIN * 2,MIN_FLOATING_SIZE.height);
const width=Math.min(DEFAULT_FLOATING_SIZE.width,usableWidth);
const height=Math.min(DEFAULT_FLOATING_SIZE.height,usableHeight);
return{
left:Math.max(VIEWPORT_MARGIN,viewportWidth - width - VIEWPORT_MARGIN),
top:VIEWPORT_MARGIN,
width,
height,
};
};
const clampFloatingRect=(rect,viewportWidth,viewportHeight)=>{
const maxAllowedWidth=Math.max(MIN_FLOATING_SIZE.width,viewportWidth - VIEWPORT_MARGIN * 2);
const maxAllowedHeight=Math.max(MIN_FLOATING_SIZE.height,viewportHeight - VIEWPORT_MARGIN * 2);
const width=clampNumber(Math.round(rect.width),MIN_FLOATING_SIZE.width,maxAllowedWidth);
const height=clampNumber(Math.round(rect.height),MIN_FLOATING_SIZE.height,maxAllowedHeight);
const maxLeft=Math.max(VIEWPORT_MARGIN,viewportWidth - width - VIEWPORT_MARGIN);
const maxTop=Math.max(VIEWPORT_MARGIN,viewportHeight - height - VIEWPORT_MARGIN);
return{
left:clampNumber(Math.round(rect.left),VIEWPORT_MARGIN,maxLeft),
top:clampNumber(Math.round(rect.top),VIEWPORT_MARGIN,maxTop),
width,
height,
};
};
const computeFloatingResizeRect=(startRect,direction,deltaX,deltaY,viewportWidth,viewportHeight)=>{
let nextLeft=startRect.left;
let nextTop=startRect.top;
let nextWidth=startRect.width;
let nextHeight=startRect.height;
if(direction.includes("e")){
nextWidth=startRect.width + deltaX;
}
if(direction.includes("w")){
const proposedWidth=startRect.width - deltaX;
const clampedWidth=Math.max(MIN_FLOATING_SIZE.width,proposedWidth);
nextLeft=startRect.left +(startRect.width - clampedWidth);
nextWidth=clampedWidth;
}
if(direction.includes("s")){
nextHeight=startRect.height + deltaY;
}
if(direction.includes("n")){
const proposedHeight=startRect.height - deltaY;
const clampedHeight=Math.max(MIN_FLOATING_SIZE.height,proposedHeight);
nextTop=startRect.top +(startRect.height - clampedHeight);
nextHeight=clampedHeight;
}
return clampFloatingRect({left:nextLeft,top:nextTop,width:nextWidth,height:nextHeight},viewportWidth,viewportHeight);
};
const createDefaultFloatingState=(viewportWidth,viewportHeight)=>({
mode:"closed",
rect:createDefaultFloatingRect(viewportWidth,viewportHeight),
minimized:false,
updatedAt:0,
});
const normalizePersistedFloatingState=(rawState,viewportWidth,viewportHeight)=>{
const fallback=createDefaultFloatingState(viewportWidth,viewportHeight);
if(!rawState||typeof rawState!=="object"){
return fallback;
}
const candidate=rawState;
const mode=candidate.mode==="normal"?"normal":"closed";
const rawRect=candidate.rect;
const hasValidRect=rawRect&&
typeof rawRect.left==="number"&&
typeof rawRect.top==="number"&&
typeof rawRect.width==="number"&&
typeof rawRect.height==="number";
const rawMinPos=candidate.minimizedPosition;
const hasValidMinPos=rawMinPos&&
typeof rawMinPos.left==="number"&&
Number.isFinite(rawMinPos.left)&&
typeof rawMinPos.top==="number"&&
Number.isFinite(rawMinPos.top);
return{
mode,
rect:hasValidRect
?clampFloatingRect(rawRect,viewportWidth,viewportHeight)
:fallback.rect,
minimized:candidate.minimized===true,
minimizedPosition:hasValidMinPos
?{left:rawMinPos.left,top:rawMinPos.top}
:undefined,
updatedAt:typeof candidate.updatedAt==="number"?candidate.updatedAt:0,
};
};
const transitionFloatingMode=(currentMode,action)=>{
if(action==="open"){
return "normal";
}
if(action==="close"){
return "closed";
}
return currentMode==="normal"?"closed":"normal";
};
const FLOATING_SHADOW_LABELS={
"pt-BR":{
panelTitle:"Tabora",
minimizeLabel:"Minimizar painel",
closeLabel:"Fechar painel",
cspTitle:"Site bloqueou o painel incorporado (CSP)",
cspDescription:"A política de segurança deste site impede iframes de extensão. Use os controles rápidos abaixo ou tente novamente.",
cspRetry:"Tentar novamente",
cspTabsHeading:"Abas abertas",
cspSessionsHeading:"Sessões salvas",
cspEmptyTabs:"Nenhuma aba encontrada.",
cspEmptySessions:"Nenhuma sessão salva.",
cspActivateTab:"Ir para aba",
cspCloseTab:"Fechar aba",
cspRestoreSession:"Restaurar",
cspLoading:"Carregando...",
},
en:{
panelTitle:"Tabora",
minimizeLabel:"Minimize panel",
closeLabel:"Close panel",
cspTitle:"Site blocked embedded panel (CSP)",
cspDescription:"This site's security policy blocks extension iframes. Use the quick controls below or try again.",
cspRetry:"Try again",
cspTabsHeading:"Open tabs",
cspSessionsHeading:"Saved sessions",
cspEmptyTabs:"No tabs found.",
cspEmptySessions:"No saved sessions.",
cspActivateTab:"Switch to tab",
cspCloseTab:"Close tab",
cspRestoreSession:"Restore",
cspLoading:"Loading...",
},
};
const getFloatingShadowLabels=(locale)=>FLOATING_SHADOW_LABELS[locale]??FLOATING_SHADOW_LABELS["pt-BR"];
const createCspActionButton=(documentRef,labelText,onPress)=>{
const buttonElement=documentRef.createElement("button");
buttonElement.type="button";
buttonElement.className="tabora-csp-action-btn";
buttonElement.textContent=labelText;
buttonElement.addEventListener("click",onPress);
return buttonElement;
};
const renderCspTabsList=(documentRef,containerElement,tabs,labels,handlers)=>{
containerElement.replaceChildren();
if(tabs.length===0){
const emptyMessage=documentRef.createElement("p");
emptyMessage.className="tabora-csp-empty";
emptyMessage.textContent=labels.cspEmptyTabs;
containerElement.appendChild(emptyMessage);
return;
}
for(const tabEntry of tabs){
const rowElement=documentRef.createElement("div");
rowElement.className="tabora-csp-row";
const labelElement=documentRef.createElement("span");
labelElement.className="tabora-csp-row-label";
labelElement.textContent=tabEntry.title||tabEntry.url||String(tabEntry.id);
const actionsElement=documentRef.createElement("div");
actionsElement.className="tabora-csp-row-actions";
actionsElement.appendChild(createCspActionButton(documentRef,labels.cspActivateTab,()=>handlers.onActivateTab(tabEntry.id,tabEntry.windowId)));
actionsElement.appendChild(createCspActionButton(documentRef,labels.cspCloseTab,()=>handlers.onCloseTab(tabEntry.id)));
rowElement.append(labelElement,actionsElement);
containerElement.appendChild(rowElement);
}
};
const renderCspSessionsList=(documentRef,containerElement,sessions,labels,handlers)=>{
containerElement.replaceChildren();
if(sessions.length===0){
const emptyMessage=documentRef.createElement("p");
emptyMessage.className="tabora-csp-empty";
emptyMessage.textContent=labels.cspEmptySessions;
containerElement.appendChild(emptyMessage);
return;
}
for(const sessionEntry of sessions){
const rowElement=documentRef.createElement("div");
rowElement.className="tabora-csp-row";
const labelElement=documentRef.createElement("span");
labelElement.className="tabora-csp-row-label";
labelElement.textContent = `${sessionEntry.name} (${sessionEntry.tabs})`;
const actionsElement=documentRef.createElement("div");
actionsElement.className="tabora-csp-row-actions";
actionsElement.appendChild(createCspActionButton(documentRef,labels.cspRestoreSession,()=>handlers.onRestoreSession(sessionEntry.id)));
rowElement.append(labelElement,actionsElement);
containerElement.appendChild(rowElement);
}
};
const sendRuntimePopupMessage=async(type,payload={})=>{
if(typeof chrome==="undefined"||!chrome.runtime?.sendMessage){
return null;
}
return new Promise((resolve)=>{
chrome.runtime.sendMessage({type,payload},(rawResponse)=>{
if(chrome.runtime?.lastError){
resolve(null);
return;
}
const typedResponse=rawResponse;
if(typedResponse?.ok){
resolve(typedResponse.payload??null);
return;
}
resolve(null);
});
});
};
const fetchCspFallbackTabs=async()=>{
const responseTabs=await sendRuntimePopupMessage("POPUP_GET_TABS");
return Array.isArray(responseTabs)?responseTabs:[];
};
const fetchCspFallbackSessions=async()=>{
const responseSessions=await sendRuntimePopupMessage("POPUP_GET_SESSIONS");
return Array.isArray(responseSessions)?responseSessions:[];
};
const activateCspFallbackTab=(tabId,windowId)=>sendRuntimePopupMessage("POPUP_ACTIVATE_TAB",{id:tabId,windowId});
const closeCspFallbackTab=(tabId)=>sendRuntimePopupMessage("POPUP_CLOSE_TAB",{id:tabId});
const restoreCspFallbackSession=(sessionId)=>sendRuntimePopupMessage("POPUP_RESTORE_SESSION",{id:sessionId});
class FloatingCspFallback{
documentRef;
onRetryIframe;
rootElement=null;
tabsListElement=null;
sessionsListElement=null;
activeLocale="pt-BR";
constructor(documentRef,onRetryIframe){
this.documentRef=documentRef;
this.onRetryIframe=onRetryIframe;
}
mount=(bodyElement,locale)=>{
this.activeLocale=locale;
const labels=getFloatingShadowLabels(locale);
const containerElement=this.documentRef.createElement("div");
containerElement.className="tabora-csp-fallback";
const bannerElement=this.documentRef.createElement("div");
bannerElement.className="tabora-csp-banner";
const bannerTitle=this.documentRef.createElement("h3");
bannerTitle.className="tabora-csp-banner-title";
bannerTitle.textContent=labels.cspTitle;
const bannerDesc=this.documentRef.createElement("p");
bannerDesc.className="tabora-csp-banner-desc";
bannerDesc.textContent=labels.cspDescription;
const retryButton=this.documentRef.createElement("button");
retryButton.type="button";
retryButton.className="tabora-csp-retry-btn";
retryButton.textContent=labels.cspRetry;
retryButton.addEventListener("click",this.onRetryIframe);
bannerElement.append(bannerTitle,bannerDesc,retryButton);
const tabsSection=this.buildSection(labels.cspTabsHeading,labels.cspLoading);
this.tabsListElement=tabsSection.listElement;
const sessionsSection=this.buildSection(labels.cspSessionsHeading,labels.cspLoading);
this.sessionsListElement=sessionsSection.listElement;
containerElement.append(bannerElement,tabsSection.sectionElement,sessionsSection.sectionElement);
bodyElement.replaceChildren(containerElement);
this.rootElement=containerElement;
void this.refreshLists();
};
buildSection=(headingText,loadingText)=>{
const sectionElement=this.documentRef.createElement("section");
sectionElement.className="tabora-csp-section";
const titleElement=this.documentRef.createElement("h4");
titleElement.className="tabora-csp-section-title";
titleElement.textContent=headingText;
const listElement=this.documentRef.createElement("div");
listElement.className="tabora-csp-list";
const loadingNote=this.documentRef.createElement("p");
loadingNote.className="tabora-csp-empty";
loadingNote.textContent=loadingText;
listElement.appendChild(loadingNote);
sectionElement.append(titleElement,listElement);
return{sectionElement,listElement};
};
refreshLists=async()=>{
const labels=getFloatingShadowLabels(this.activeLocale);
const[tabs,sessions]=await Promise.all([
fetchCspFallbackTabs(),
fetchCspFallbackSessions(),
]);
if(this.tabsListElement){
renderCspTabsList(this.documentRef,this.tabsListElement,tabs,labels,{
onActivateTab:(tabId,windowId)=>{
void activateCspFallbackTab(tabId,windowId);
},
onCloseTab:(tabId)=>{
void closeCspFallbackTab(tabId).then(()=>this.refreshLists());
},
});
}
if(this.sessionsListElement){
renderCspSessionsList(this.documentRef,this.sessionsListElement,sessions,labels,{
onRestoreSession:(sessionId)=>{
void restoreCspFallbackSession(sessionId);
},
});
}
};
unmount=()=>{
this.rootElement?.remove();
this.rootElement=null;
this.tabsListElement=null;
this.sessionsListElement=null;
};
}
class CspViolationWatcher{
documentRef;
onExtensionFrameBlocked;
isListening=false;
constructor(documentRef,onExtensionFrameBlocked){
this.documentRef=documentRef;
this.onExtensionFrameBlocked=onExtensionFrameBlocked;
}
handleViolation=(violationEvent)=>{
const blockedUri=violationEvent.blockedURI??"";
const directive=violationEvent.effectiveDirective||violationEvent.violatedDirective||"";
const isFrameDirective=directive.includes("frame-src")||
directive.includes("child-src")||
directive.includes("default-src");
if(!isFrameDirective){
return;
}
const extensionOrigin=typeof chrome!=="undefined"&&chrome.runtime?.getURL
?chrome.runtime.getURL("")
:"chrome-extension://";
if(blockedUri.startsWith(extensionOrigin)||blockedUri.startsWith("chrome-extension://")){
this.onExtensionFrameBlocked();
}
};
start=()=>{
if(this.isListening){
return;
}
this.isListening=true;
this.documentRef.addEventListener("securitypolicyviolation",this.handleViolation);
};
stop=()=>{
if(!this.isListening){
return;
}
this.isListening=false;
this.documentRef.removeEventListener("securitypolicyviolation",this.handleViolation);
};
}
const readViewportDimensions=(windowRef)=>({
width:windowRef.visualViewport?.width??windowRef.innerWidth??1280,
height:windowRef.visualViewport?.height??windowRef.innerHeight??800,
});
const applyPanelRectStyles=(panelElement,rect)=>{
panelElement.style.left = `${rect.left}px`;
panelElement.style.top = `${rect.top}px`;
panelElement.style.width = `${rect.width}px`;
panelElement.style.height = `${rect.height}px`;
};
const clampRectForViewport=(windowRef,rect)=>{
const viewport=readViewportDimensions(windowRef);
return clampFloatingRect(rect,viewport.width,viewport.height);
};
const clampMinimizedPosition=(windowRef,pos,barWidth=108,barHeight=40)=>{
const viewport=readViewportDimensions(windowRef);
const maxLeft=Math.max(0,viewport.width - barWidth);
const maxTop=Math.max(0,viewport.height - barHeight);
return{
left:Math.min(maxLeft,Math.max(0,Math.round(pos.left))),
top:Math.min(maxTop,Math.max(0,Math.round(pos.top))),
};
};
const applyMinimizedBarPosition=(barElement,pos)=>{
barElement.style.left = `${pos.left}px`;
barElement.style.top = `${pos.top}px`;
};
const syncMinimizedBarElement=(windowRef,barElement,pos)=>{
const clamped=clampMinimizedPosition(windowRef,pos,barElement.offsetWidth||108,barElement.offsetHeight||40);
applyMinimizedBarPosition(barElement,clamped);
};
const INTERACTIVE_SELECTOR="button, input, select, textarea, a, [role='button']";
const DRAG_THRESHOLD_PX=3;
class DragResizeController{
windowRef;
hostRefs;
getCurrentRect;
onRectChange;
onMinimizedPositionChange;
activeInteraction=null;
latestMinimizedPos=null;
suppressMinimizedClick=false;
rafId=null;
pendingFrameApply=null;
disposers=[];
constructor(windowRef,hostRefs,getCurrentRect,onRectChange,onMinimizedPositionChange){
this.windowRef=windowRef;
this.hostRefs=hostRefs;
this.getCurrentRect=getCurrentRect;
this.onRectChange=onRectChange;
this.onMinimizedPositionChange=onMinimizedPositionChange;
}
scheduleFrame=(applyDom)=>{
this.pendingFrameApply=applyDom;
if(this.rafId!==null){
return;
}
this.rafId=this.windowRef.requestAnimationFrame(()=>{
this.rafId=null;
const pending=this.pendingFrameApply;
this.pendingFrameApply=null;
pending?.();
});
};
flushPendingFrame=()=>{
if(this.rafId!==null){
this.windowRef.cancelAnimationFrame(this.rafId);
this.rafId=null;
}
const pending=this.pendingFrameApply;
this.pendingFrameApply=null;
pending?.();
};
bindListener=(target,eventType,handler,capture=false)=>{
target.addEventListener(eventType,handler,capture);
this.disposers.push(()=>target.removeEventListener(eventType,handler,capture));
};
startInteraction=(pointerEvent,interaction)=>{
const targetElement=pointerEvent.target;
if((interaction.kind==="drag"||interaction.kind==="minimized-drag")&&
targetElement?.closest(INTERACTIVE_SELECTOR)){
return;
}
pointerEvent.preventDefault();
this.activeInteraction=interaction;
if(interaction.kind!=="minimized-drag"){
this.hostRefs.panelElement.setAttribute("data-interacting","true");
}
try{
pointerEvent.currentTarget?.setPointerCapture?.(pointerEvent.pointerId);
}
catch{}
};
applyDragOrResizeDelta=(deltaX,deltaY)=>{
if(!this.activeInteraction){
return;
}
if(this.activeInteraction.kind==="minimized-drag"){
if(Math.abs(deltaX)>DRAG_THRESHOLD_PX||Math.abs(deltaY)>DRAG_THRESHOLD_PX){
this.activeInteraction.hasMoved=true;
}
const nextPos=clampMinimizedPosition(this.windowRef,{left:this.activeInteraction.startPos.left + deltaX,top:this.activeInteraction.startPos.top + deltaY},this.activeInteraction.width,this.activeInteraction.height);
this.latestMinimizedPos=nextPos;
this.scheduleFrame(()=>applyMinimizedBarPosition(this.hostRefs.minimizedBarElement,nextPos));
this.onMinimizedPositionChange(nextPos,false);
return;
}
const viewport=readViewportDimensions(this.windowRef);
const nextRect=this.activeInteraction.kind==="drag"
?clampFloatingRect({
...this.activeInteraction.startRect,
left:this.activeInteraction.startRect.left + deltaX,
top:this.activeInteraction.startRect.top + deltaY,
},viewport.width,viewport.height)
:computeFloatingResizeRect(this.activeInteraction.startRect,this.activeInteraction.direction,deltaX,deltaY,viewport.width,viewport.height);
this.scheduleFrame(()=>applyPanelRectStyles(this.hostRefs.panelElement,nextRect));
this.onRectChange(nextRect,false);
};
handlePointerMove=(pointerEvent)=>{
if(this.activeInteraction){
this.applyDragOrResizeDelta(pointerEvent.clientX - this.activeInteraction.startX,pointerEvent.clientY - this.activeInteraction.startY);
}
};
finishInteraction=()=>{
if(!this.activeInteraction){
return;
}
const finished=this.activeInteraction;
this.activeInteraction=null;
this.flushPendingFrame();
if(finished.kind==="minimized-drag"){
if(finished.hasMoved){
this.suppressMinimizedClick=true;
}
if(this.latestMinimizedPos){
this.onMinimizedPositionChange(this.latestMinimizedPos,true);
}
this.latestMinimizedPos=null;
return;
}
this.hostRefs.panelElement.setAttribute("data-interacting","false");
this.onRectChange(this.getCurrentRect(),true);
};
beginExternalDrag=(screenX,screenY)=>{
this.activeInteraction={kind:"drag",startX:screenX,startY:screenY,startRect:{...this.getCurrentRect()}};
this.hostRefs.panelElement.setAttribute("data-interacting","true");
};
updateExternalDrag=(screenX,screenY)=>{
if(this.activeInteraction?.kind==="drag"){
this.applyDragOrResizeDelta(screenX - this.activeInteraction.startX,screenY - this.activeInteraction.startY);
}
};
endExternalDrag=()=>this.finishInteraction();
attach=()=>{
this.bindListener(this.hostRefs.headerElement,"pointerdown",((event)=>{
if(event.button===0){
this.startInteraction(event,{kind:"drag",startX:event.clientX,startY:event.clientY,startRect:{...this.getCurrentRect()}});
}
}));
this.bindListener(this.hostRefs.minimizedBarElement,"pointerdown",(()=>{
this.suppressMinimizedClick=false;
}),true);
this.bindListener(this.hostRefs.minimizedBarElement,"pointerdown",((event)=>{
if(event.button!==0){
return;
}
const rect=this.hostRefs.minimizedBarElement.getBoundingClientRect();
this.latestMinimizedPos={left:rect.left,top:rect.top};
this.startInteraction(event,{
kind:"minimized-drag",
startX:event.clientX,
startY:event.clientY,
startPos:{left:rect.left,top:rect.top},
width:rect.width||108,
height:rect.height||40,
hasMoved:false,
});
}));
this.bindListener(this.hostRefs.minimizedBarElement,"click",((event)=>{
if(this.suppressMinimizedClick){
event.preventDefault();
event.stopPropagation();
this.suppressMinimizedClick=false;
}
}),true);
for(const handleEntry of this.hostRefs.resizeHandles){
this.bindListener(handleEntry.element,"pointerdown",((event)=>{
if(event.button===0){
this.startInteraction(event,{
kind:"resize",
direction:handleEntry.direction,
startX:event.clientX,
startY:event.clientY,
startRect:{...this.getCurrentRect()},
});
}
}));
}
this.bindListener(this.windowRef,"pointermove",this.handlePointerMove);
this.bindListener(this.windowRef,"pointerup",this.finishInteraction);
this.bindListener(this.windowRef,"pointercancel",this.finishInteraction);
};
detach=()=>{
this.activeInteraction=null;
this.latestMinimizedPos=null;
this.suppressMinimizedClick=false;
this.pendingFrameApply=null;
if(this.rafId!==null){
this.windowRef.cancelAnimationFrame(this.rafId);
this.rafId=null;
}
for(const disposeListener of this.disposers){
disposeListener();
}
this.disposers=[];
};
}
const dispatchFloatingWindowMessage=(event,actions)=>{
const messagePayload=event.data;
if(!messagePayload||typeof messagePayload!=="object"){
return;
}
if(messagePayload.type==="TABORA_FLOATING_MINIMIZE"){
actions.onMinimize();
return;
}
if(messagePayload.type==="TABORA_FLOATING_CLOSE"){
actions.onClose();
return;
}
if(messagePayload.type==="TABORA_FLOATING_DRAG_START"&&
typeof messagePayload.screenX==="number"&&
typeof messagePayload.screenY==="number"){
actions.dragResize?.beginExternalDrag(messagePayload.screenX,messagePayload.screenY);
return;
}
if(messagePayload.type==="TABORA_FLOATING_DRAG_MOVE"&&
typeof messagePayload.screenX==="number"&&
typeof messagePayload.screenY==="number"){
actions.dragResize?.updateExternalDrag(messagePayload.screenX,messagePayload.screenY);
return;
}
if(messagePayload.type==="TABORA_FLOATING_DRAG_END"){
actions.dragResize?.endExternalDrag();
}
};
const FLOATING_HOST_BASE_CSS = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  width: 0;
  height: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  overflow: visible;
  z-index: 2147483647;
  pointer-events: none;
  --tb-bg: oklch(0.985 0.004 250);
  --tb-surface: oklch(0.965 0.005 250);
  --tb-fg: oklch(0.22 0.02 255);
  --tb-muted: oklch(0.45 0.02 255);
  --tb-border: oklch(0.88 0.008 250);
  --tb-accent: oklch(0.94 0.008 250);
  --tb-primary: oklch(0.48 0.11 195);
  --tb-primary-fg: oklch(0.99 0.01 195);
  --tb-danger: oklch(0.52 0.2 25);
  --tb-danger-soft: oklch(0.52 0.2 25 / 0.12);
  --tb-ring: oklch(0.48 0.11 195);
  --tb-shadow: 0 20px 50px oklch(0.1 0 0 / 0.18);
}
:host([data-theme="dark"]) {
  --tb-bg: oklch(0.16 0.008 255);
  --tb-surface: oklch(0.18 0.009 255);
  --tb-fg: oklch(0.93 0.006 250);
  --tb-muted: oklch(0.72 0.012 255);
  --tb-border: oklch(0.3 0.01 255);
  --tb-accent: oklch(0.24 0.01 255);
  --tb-primary: oklch(0.72 0.1 195);
  --tb-primary-fg: oklch(0.18 0.02 200);
  --tb-danger: oklch(0.68 0.16 25);
  --tb-danger-soft: oklch(0.68 0.16 25 / 0.16);
  --tb-ring: oklch(0.72 0.1 195);
  --tb-shadow: 0 20px 50px oklch(0.05 0 0 / 0.36);
}
:host::backdrop {
  background: transparent;
  pointer-events: none;
}
`;
const FLOATING_PANEL_AND_HEADER_CSS = `
.tabora-panel {
  position: fixed;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  pointer-events: auto;
  border-radius: 12px;
  border: 1px solid var(--tb-border);
  background: var(--tb-bg);
  color: var(--tb-fg);
  box-shadow: var(--tb-shadow);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  line-height: 1.4;
  overflow: hidden;
}
.tabora-panel[data-interacting="false"] {
  transition: left 140ms ease-out, top 140ms ease-out, width 140ms ease-out, height 140ms ease-out;
}
.tabora-panel[data-interacting="true"] {
  transition: none;
  user-select: none;
}
.tabora-header { height: 8px; flex-shrink: 0; cursor: grab; user-select: none; touch-action: none; background: transparent; }
.tabora-header:active { cursor: grabbing; }
.tabora-minimized-bar { position: fixed; display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 12px; border-radius: 10px; border: 1px solid var(--tb-border); background: var(--tb-surface); color: var(--tb-fg); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18); cursor: grab; user-select: none; touch-action: none; pointer-events: auto; z-index: 2147483647; }
.tabora-minimized-bar:active { cursor: grabbing; }
.tabora-brand-mark { display: inline-flex; align-items: center; gap: 2px; height: 14px; padding-right: 4px; }
.tabora-brand-mark span { display: block; width: 2.5px; height: 12px; border-radius: 2px; background: var(--tb-primary); }
.tabora-brand-mark span:nth-child(2) { height: 14px; }
.tabora-brand-mark span:nth-child(3) { height: 10px; }
.tabora-min-btn { width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--tb-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; }
.tabora-min-btn:hover { background: var(--tb-accent); color: var(--tb-fg); }
.tabora-min-btn[data-action="close"]:hover { background: var(--tb-danger-soft); color: var(--tb-danger); }
`;
const FLOATING_BODY_AND_HANDLES_CSS = `
.tabora-body { position: relative; flex: 1; min-height: 0; background: var(--tb-bg); }
.tabora-iframe { display: block; width: 100%; height: 100%; border: 0; background: var(--tb-bg); }
.tabora-pointer-shield { position: absolute; inset: 0; display: none; z-index: 2; background: transparent; }
.tabora-panel[data-interacting="true"] .tabora-pointer-shield { display: block; }
.tabora-resize-handle { position: absolute; z-index: 3; touch-action: none; }
.tabora-resize-n { top: 0; left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
.tabora-resize-s { bottom: 0; left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
.tabora-resize-e { top: 8px; right: 0; bottom: 8px; width: 6px; cursor: ew-resize; }
.tabora-resize-w { top: 8px; left: 0; bottom: 8px; width: 6px; cursor: ew-resize; }
.tabora-resize-ne { top: 0; right: 0; width: 10px; height: 10px; cursor: nesw-resize; }
.tabora-resize-nw { top: 0; left: 0; width: 10px; height: 10px; cursor: nwse-resize; }
.tabora-resize-se { bottom: 0; right: 0; width: 10px; height: 10px; cursor: nwse-resize; }
.tabora-resize-sw { bottom: 0; left: 0; width: 10px; height: 10px; cursor: nesw-resize; }
`;
const FLOATING_CSP_FALLBACK_CSS = `
.tabora-csp-fallback { box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; width: 100%; height: 100%; padding: 14px; overflow-y: auto; background: var(--tb-bg); color: var(--tb-fg); }
.tabora-csp-banner { box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--tb-border); border-radius: 8px; background: var(--tb-surface); }
.tabora-csp-banner-title { margin: 0; font-size: 13px; font-weight: 700; color: var(--tb-fg); }
.tabora-csp-banner-desc { margin: 0; font-size: 12px; color: var(--tb-muted); }
.tabora-csp-retry-btn {
  align-self: flex-start;
  box-sizing: border-box;
  height: 32px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: var(--tb-primary);
  color: var(--tb-primary-fg);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.tabora-csp-retry-btn:focus-visible { outline: 2px solid var(--tb-ring); outline-offset: 1px; }
.tabora-csp-section { display: flex; flex-direction: column; gap: 6px; }
.tabora-csp-section-title {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--tb-muted);
}
.tabora-csp-list { display: flex; flex-direction: column; gap: 4px; }
.tabora-csp-row {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--tb-border);
  border-radius: 6px;
  background: var(--tb-surface);
}
.tabora-csp-row-label {
  min-width: 0;
  flex: 1;
  font-size: 12px;
  font-weight: 500;
  color: var(--tb-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tabora-csp-row-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.tabora-csp-action-btn {
  box-sizing: border-box;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--tb-border);
  border-radius: 5px;
  background: var(--tb-bg);
  color: var(--tb-fg);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.tabora-csp-action-btn:hover { background: var(--tb-accent); }
.tabora-csp-action-btn:focus-visible { outline: 2px solid var(--tb-ring); outline-offset: 1px; }
.tabora-csp-empty { margin: 0; font-size: 12px; color: var(--tb-muted); }
`;
const COMBINED_FLOATING_CSS=[
FLOATING_HOST_BASE_CSS,
FLOATING_PANEL_AND_HEADER_CSS,
FLOATING_BODY_AND_HANDLES_CSS,
FLOATING_CSP_FALLBACK_CSS,
].join("\n");
const applyFloatingShadowStyles=(shadowRoot,documentRef)=>{
if("adoptedStyleSheets" in shadowRoot&&typeof CSSStyleSheet!=="undefined"){
try{
const sheet=new CSSStyleSheet();
sheet.replaceSync(COMBINED_FLOATING_CSS);
shadowRoot.adoptedStyleSheets=[sheet];
return;
}
catch{}
}
const styleElement=documentRef.createElement("style");
styleElement.textContent=COMBINED_FLOATING_CSS;
shadowRoot.appendChild(styleElement);
};
const SVG_NS_URI="http://www.w3.org/2000/svg";
const createSvgPathNode=(documentRef,pathData)=>{
const pathNode=documentRef.createElementNS(SVG_NS_URI,"path");
pathNode.setAttribute("d",pathData);
return pathNode;
};
const createFloatingSvgIcon=(documentRef,iconName)=>{
const svgElement=documentRef.createElementNS(SVG_NS_URI,"svg");
svgElement.setAttribute("width","15");
svgElement.setAttribute("height","15");
svgElement.setAttribute("viewBox","0 0 24 24");
svgElement.setAttribute("fill","none");
svgElement.setAttribute("stroke","currentColor");
svgElement.setAttribute("stroke-width","2");
svgElement.setAttribute("stroke-linecap","round");
svgElement.setAttribute("stroke-linejoin","round");
svgElement.setAttribute("aria-hidden","true");
if(iconName==="minimize"){
svgElement.appendChild(createSvgPathNode(documentRef,"M5 12h14"));
return svgElement;
}
svgElement.appendChild(createSvgPathNode(documentRef,"M18 6 6 18"));
svgElement.appendChild(createSvgPathNode(documentRef,"m6 6 12 12"));
return svgElement;
};
const FLOATING_HOST_ID="tabora-floating-host";
const FLOATING_RESIZE_DIRECTIONS=[
"n",
"s",
"e",
"w",
"ne",
"nw",
"se",
"sw",
];
const createFloatingHost=(documentRef)=>{
const existingHost=documentRef.getElementById(FLOATING_HOST_ID);
if(existingHost){
existingHost.remove();
}
const hostElement=documentRef.createElement("div");
hostElement.id=FLOATING_HOST_ID;
hostElement.setAttribute("popover","manual");
const shadowRoot=hostElement.attachShadow({mode:"closed"});
applyFloatingShadowStyles(shadowRoot,documentRef);
const panelElement=documentRef.createElement("div");
panelElement.className="tabora-panel";
panelElement.setAttribute("data-interacting","false");
panelElement.setAttribute("role","dialog");
const headerElement=documentRef.createElement("div");
headerElement.className="tabora-header";
const bodyElement=documentRef.createElement("div");
bodyElement.className="tabora-body";
const pointerShield=documentRef.createElement("div");
pointerShield.className="tabora-pointer-shield";
panelElement.append(headerElement,bodyElement,pointerShield);
const resizeHandles=FLOATING_RESIZE_DIRECTIONS.map((direction)=>{
const handleElement=documentRef.createElement("div");
handleElement.className = `tabora-resize-handle tabora-resize-${direction}`;
panelElement.appendChild(handleElement);
return{direction,element:handleElement};
});
shadowRoot.appendChild(panelElement);
const minimizedBarElement=documentRef.createElement("div");
minimizedBarElement.className="tabora-minimized-bar";
minimizedBarElement.style.display="none";
const brandMark=documentRef.createElement("span");
brandMark.className="tabora-brand-mark";
brandMark.append(documentRef.createElement("span"),documentRef.createElement("span"),documentRef.createElement("span"));
const maximizeButton=documentRef.createElement("button");
maximizeButton.type="button";
maximizeButton.className="tabora-min-btn";
maximizeButton.appendChild(createFloatingSvgIcon(documentRef,"minimize"));
const minimizedCloseButton=documentRef.createElement("button");
minimizedCloseButton.type="button";
minimizedCloseButton.className="tabora-min-btn";
minimizedCloseButton.setAttribute("data-action","close");
minimizedCloseButton.appendChild(createFloatingSvgIcon(documentRef,"close"));
minimizedBarElement.append(brandMark,maximizeButton,minimizedCloseButton);
shadowRoot.appendChild(minimizedBarElement);
return{
hostElement,
shadowRoot,
panelElement,
headerElement,
bodyElement,
minimizedBarElement,
maximizeButton,
minimizedCloseButton,
resizeHandles,
};
};
const syncFloatingHostAppearance=(refs,locale,theme)=>{
const labels=getFloatingShadowLabels(locale);
refs.hostElement.setAttribute("data-theme",theme);
refs.panelElement.setAttribute("aria-label",labels.panelTitle);
refs.maximizeButton.setAttribute("aria-label",labels.panelTitle);
refs.maximizeButton.setAttribute("title",labels.panelTitle);
refs.minimizedCloseButton.setAttribute("aria-label",labels.closeLabel);
refs.minimizedCloseButton.setAttribute("title",labels.closeLabel);
};
const mountTopLayerHost=(documentRef,hostElement)=>{
const mountTarget=documentRef.body||documentRef.documentElement;
if(!mountTarget){
return false;
}
if(!hostElement.isConnected){
mountTarget.appendChild(hostElement);
}
try{
hostElement.showPopover?.();
}
catch{}
return hostElement.isConnected;
};
const unmountTopLayerHost=(hostElement)=>{
try{
hostElement.hidePopover?.();
}
catch{}
hostElement.remove();
};
const IFRAME_HANDSHAKE_TIMEOUT_MS=2800;
class IframeMountController{
documentRef;
windowRef;
onBlockedOrTimeout;
iframeElement=null;
handshakeTimer=null;
handshakeConfirmed=false;
messageListenerBound=false;
constructor(documentRef,windowRef,onBlockedOrTimeout){
this.documentRef=documentRef;
this.windowRef=windowRef;
this.onBlockedOrTimeout=onBlockedOrTimeout;
}
handleWindowMessage=(messageEvent)=>{
const messagePayload=messageEvent.data;
if(!messagePayload||
typeof messagePayload!=="object"||
messagePayload.source!==FLOATING_HANDSHAKE_SOURCE||
messagePayload.type!==FLOATING_HANDSHAKE_TYPE){
return;
}
this.handshakeConfirmed=true;
this.clearHandshakeTimer();
};
clearHandshakeTimer=()=>{
if(this.handshakeTimer!==null){
clearTimeout(this.handshakeTimer);
this.handshakeTimer=null;
}
};
mount=(bodyElement)=>{
this.unmount();
this.handshakeConfirmed=false;
const iframeUrl=typeof chrome!=="undefined"&&chrome.runtime?.getURL
?chrome.runtime.getURL(FLOATING_EMBEDDED_POPUP_PATH)
:FLOATING_EMBEDDED_POPUP_PATH;
const iframeElement=this.documentRef.createElement("iframe");
iframeElement.className="tabora-iframe";
iframeElement.src=iframeUrl;
iframeElement.setAttribute("title","Tabora");
bodyElement.replaceChildren(iframeElement);
this.iframeElement=iframeElement;
if(!this.messageListenerBound){
this.windowRef.addEventListener("message",this.handleWindowMessage);
this.messageListenerBound=true;
}
this.handshakeTimer=setTimeout(()=>{
this.handshakeTimer=null;
if(!this.handshakeConfirmed){
this.onBlockedOrTimeout();
}
},IFRAME_HANDSHAKE_TIMEOUT_MS);
};
isReady=()=>this.handshakeConfirmed;
unmount=()=>{
this.clearHandshakeTimer();
if(this.messageListenerBound){
this.windowRef.removeEventListener("message",this.handleWindowMessage);
this.messageListenerBound=false;
}
this.iframeElement?.remove();
this.iframeElement=null;
this.handshakeConfirmed=false;
};
}
const TABORA_STORAGE_KEYS={
customizations:"tabora.customizations",
windowLabels:"tabora.windowLabels",
tabMetadata:"tabora_tab_metadata",
sessions:"tabora_sessions",
originalMeta:"tabora_original_meta",
clipboardSession:"tabora.sessionClipboard",
floatingState:"tabora.floatingState",
floatingUiState:"tabora.floatingUiState",
floatingActiveTabId:"tabora.floatingActiveTabId",
};
const PREFERENCES_STORAGE_KEY="tabora.preferences";
const FLOATING_PERSIST_DEBOUNCE_MS=200;
const parseFloatingPreferences=(rawPreferences)=>{
const candidate=(rawPreferences&&typeof rawPreferences==="object"?rawPreferences:{});
const locale=candidate.locale==="en"?"en":"pt-BR";
const theme=candidate.theme==="dark"?"dark":"light";
return{locale,theme};
};
class FloatingStatePersistence{
windowRef;
persistTimer=null;
unsubscribeStorage=null;
constructor(windowRef){
this.windowRef=windowRef;
}
readViewport=()=>({
width:this.windowRef.visualViewport?.width??this.windowRef.innerWidth??1280,
height:this.windowRef.visualViewport?.height??this.windowRef.innerHeight??800,
});
loadInitial=async()=>{
const viewport=this.readViewport();
if(typeof chrome==="undefined"||!chrome.storage?.local){
return{
floatingState:normalizePersistedFloatingState(null,viewport.width,viewport.height),
preferences:{locale:"pt-BR",theme:"light"},
};
}
try{
const storedMap=await chrome.storage.local.get([
TABORA_STORAGE_KEYS.floatingState,
PREFERENCES_STORAGE_KEY,
]);
return{
floatingState:normalizePersistedFloatingState(storedMap[TABORA_STORAGE_KEYS.floatingState],viewport.width,viewport.height),
preferences:parseFloatingPreferences(storedMap[PREFERENCES_STORAGE_KEY]),
};
}
catch{
return{
floatingState:normalizePersistedFloatingState(null,viewport.width,viewport.height),
preferences:{locale:"pt-BR",theme:"light"},
};
}
};
saveImmediate=async(state)=>{
if(this.persistTimer!==null){
clearTimeout(this.persistTimer);
this.persistTimer=null;
}
if(typeof chrome==="undefined"||!chrome.storage?.local){
return;
}
try{
await chrome.storage.local.set({[TABORA_STORAGE_KEYS.floatingState]:state});
}
catch{}
};
scheduleSave=(getState)=>{
if(this.persistTimer!==null){
clearTimeout(this.persistTimer);
}
this.persistTimer=setTimeout(()=>{
this.persistTimer=null;
void this.saveImmediate(getState());
},FLOATING_PERSIST_DEBOUNCE_MS);
};
subscribeExternalChanges=({onRemoteState,onPreferences,})=>{
if(typeof chrome==="undefined"||!chrome.storage?.onChanged||this.unsubscribeStorage){
return;
}
const listener=(changes,areaName)=>{
if(areaName!=="local"){
return;
}
if(TABORA_STORAGE_KEYS.floatingState in changes){
const viewport=this.readViewport();
onRemoteState(normalizePersistedFloatingState(changes[TABORA_STORAGE_KEYS.floatingState]?.newValue,viewport.width,viewport.height));
}
if(PREFERENCES_STORAGE_KEY in changes){
onPreferences(parseFloatingPreferences(changes[PREFERENCES_STORAGE_KEY]?.newValue));
}
};
chrome.storage.onChanged.addListener(listener);
this.unsubscribeStorage=()=>chrome.storage.onChanged?.removeListener(listener);
};
teardown=()=>{
if(this.persistTimer!==null){
clearTimeout(this.persistTimer);
this.persistTimer=null;
}
this.unsubscribeStorage?.();
this.unsubscribeStorage=null;
};
}
const ISOLATED_PANEL_EVENT_TYPES=[
"keydown",
"keyup",
"keypress",
"pointerdown",
"mousedown",
"mouseup",
"click",
"wheel",
];
const attachPanelEventIsolation=(panelElement)=>{
const stopBubble=(domEvent)=>{
domEvent.stopPropagation();
};
for(const eventType of ISOLATED_PANEL_EVENT_TYPES){
panelElement.addEventListener(eventType,stopBubble);
}
return()=>{
for(const eventType of ISOLATED_PANEL_EVENT_TYPES){
panelElement.removeEventListener(eventType,stopBubble);
}
};
};
class FloatingOverlayController{
documentRef;
windowRef;
persistence;
hostRefs=null;
dragResize=null;
iframeController=null;
cspWatcher=null;
cspFallback=null;
detachIsolation=null;
messageListenerBound=false;
currentState;
locale="pt-BR";
theme="light";
lastPersistedTimestamp=0;
constructor(documentRef,windowRef){
this.documentRef=documentRef;
this.windowRef=windowRef;
this.persistence=new FloatingStatePersistence(windowRef);
const viewport=readViewportDimensions(windowRef);
this.currentState=createDefaultFloatingState(viewport.width,viewport.height);
}
commitGeometryUpdate=(patch,persist)=>{
const timestamp=persist?Date.now():this.currentState.updatedAt;
if(persist){
this.lastPersistedTimestamp=timestamp;
}
this.currentState={...this.currentState,...patch,updatedAt:timestamp};
if(persist){
this.persistence.scheduleSave(()=>this.currentState);
}
};
handleWindowMessage=(event)=>dispatchFloatingWindowMessage(event,{
onMinimize:()=>this.setMinimized(true),
onClose:()=>void this.close(),
dragResize:this.dragResize,
});
loadFromPersistence=async()=>{
const loaded=await this.persistence.loadInitial();
this.locale=loaded.preferences.locale;
this.theme=loaded.preferences.theme;
this.currentState=loaded.floatingState;
this.lastPersistedTimestamp=loaded.floatingState.updatedAt;
};
ensureHostMounted=()=>{
if(!this.hostRefs){
const refs=createFloatingHost(this.documentRef);
this.hostRefs=refs;
this.detachIsolation=attachPanelEventIsolation(refs.panelElement);
refs.maximizeButton.addEventListener("click",()=>this.setMinimized(false));
refs.minimizedCloseButton.addEventListener("click",()=>void this.close());
if(!this.messageListenerBound){
this.windowRef.addEventListener("message",this.handleWindowMessage);
this.messageListenerBound=true;
}
this.dragResize=new DragResizeController(this.windowRef,refs,()=>this.currentState.rect,(nextRect,persist)=>this.commitGeometryUpdate({rect:nextRect},persist),(nextPos,persist)=>this.commitGeometryUpdate({minimizedPosition:nextPos},persist));
this.dragResize.attach();
const onFallback=()=>this.activateCspFallback();
this.iframeController=new IframeMountController(this.documentRef,this.windowRef,onFallback);
this.cspWatcher=new CspViolationWatcher(this.documentRef,onFallback);
this.cspFallback=new FloatingCspFallback(this.documentRef,()=>this.mountIframe());
}
syncFloatingHostAppearance(this.hostRefs,this.locale,this.theme);
const clampedRect=clampRectForViewport(this.windowRef,this.currentState.rect);
this.currentState={...this.currentState,rect:clampedRect};
applyPanelRectStyles(this.hostRefs.panelElement,clampedRect);
this.syncMinimizedView();
return mountTopLayerHost(this.documentRef,this.hostRefs.hostElement);
};
setMinimized=(minimized)=>{
const position=this.currentState.minimizedPosition??{left:this.currentState.rect.left,top:this.currentState.rect.top};
this.lastPersistedTimestamp=Date.now();
this.currentState={...this.currentState,minimized,minimizedPosition:position,updatedAt:this.lastPersistedTimestamp};
this.persistence.scheduleSave(()=>this.currentState);
this.syncMinimizedView();
if(minimized){
this.unmountIframeOnly();
}
else if(!this.iframeController?.isReady()){
this.mountIframe();
}
};
syncMinimizedView=()=>{
if(!this.hostRefs){
return;
}
const isMinimized=Boolean(this.currentState.minimized);
this.hostRefs.panelElement.style.display=isMinimized?"none":"flex";
this.hostRefs.minimizedBarElement.style.display=isMinimized?"inline-flex":"none";
if(isMinimized){
syncMinimizedBarElement(this.windowRef,this.hostRefs.minimizedBarElement,this.currentState.minimizedPosition??{left:this.currentState.rect.left,top:this.currentState.rect.top});
}
};
mountIframe=()=>{
if(!this.hostRefs||!this.iframeController){
return;
}
this.cspFallback?.unmount();
this.cspWatcher?.start();
this.iframeController.mount(this.hostRefs.bodyElement);
};
activateCspFallback=()=>{
if(!this.hostRefs||!this.cspFallback||this.iframeController?.isReady()){
return;
}
this.iframeController?.unmount();
this.cspFallback.mount(this.hostRefs.bodyElement,this.locale);
};
handleKeydown=(keyboardEvent)=>{
if(keyboardEvent.key==="Escape"&&this.currentState.mode==="normal"){
void this.close();
}
};
handleViewportResize=()=>{
if(!this.hostRefs||this.currentState.mode!=="normal"){
return;
}
const clamped=clampRectForViewport(this.windowRef,this.currentState.rect);
this.currentState={...this.currentState,rect:clamped};
applyPanelRectStyles(this.hostRefs.panelElement,clamped);
this.syncMinimizedView();
};
unmountIframeOnly=()=>{
this.cspWatcher?.stop();
this.iframeController?.unmount();
this.cspFallback?.unmount();
};
unmountBodyAndHost=()=>{
this.unmountIframeOnly();
if(this.hostRefs){
unmountTopLayerHost(this.hostRefs.hostElement);
}
};
syncHostForCurrentMode=()=>{
if(this.currentState.mode!=="normal"){
this.unmountBodyAndHost();
return{mode:"closed",mounted:false};
}
const mounted=this.ensureHostMounted();
if(this.currentState.minimized){
this.unmountIframeOnly();
}
else if(mounted&&!this.iframeController?.isReady()){
this.mountIframe();
}
return{mode:"normal",mounted};
};
hydrate=async()=>{
await this.loadFromPersistence();
this.windowRef.addEventListener("keydown",this.handleKeydown);
this.windowRef.addEventListener("resize",this.handleViewportResize);
this.persistence.subscribeExternalChanges({
onRemoteState:(remoteState)=>{
if(remoteState.updatedAt<=this.lastPersistedTimestamp){
return;
}
this.lastPersistedTimestamp=remoteState.updatedAt;
this.currentState=remoteState;
void this.reconcile();
},
onPreferences:(prefs)=>{
this.locale=prefs.locale;
this.theme=prefs.theme;
if(this.hostRefs){
syncFloatingHostAppearance(this.hostRefs,this.locale,this.theme);
}
},
});
await this.reconcile();
};
reconcile=async()=>{
this.syncHostForCurrentMode();
};
open=async(options)=>{
if(options?.preserveMinimized){
await this.loadFromPersistence();
return this.syncHostForCurrentMode();
}
const viewport=readViewportDimensions(this.windowRef);
const nextRect=this.currentState.rect.width>0
?clampRectForViewport(this.windowRef,this.currentState.rect)
:createDefaultFloatingRect(viewport.width,viewport.height);
this.lastPersistedTimestamp=Date.now();
this.currentState={...this.currentState,mode:"normal",minimized:false,rect:nextRect,updatedAt:this.lastPersistedTimestamp};
const outcome=this.syncHostForCurrentMode();
await this.persistence.saveImmediate(this.currentState);
return outcome;
};
detachTransient=()=>{
this.unmountBodyAndHost();
return{mode:"closed",mounted:false};
};
close=async()=>{
this.lastPersistedTimestamp=Date.now();
this.currentState={...this.currentState,mode:"closed",updatedAt:this.lastPersistedTimestamp};
this.unmountBodyAndHost();
await this.persistence.saveImmediate(this.currentState);
return{mode:"closed",mounted:false};
};
toggle=async(action="toggle",options)=>{
if(action==="open"){
return this.open(options);
}
if(action==="close"){
return options?.transient?this.detachTransient():this.close();
}
return transitionFloatingMode(this.currentState.mode,action)==="normal"?this.open():this.close();
};
teardown=()=>{
this.windowRef.removeEventListener("keydown",this.handleKeydown);
this.windowRef.removeEventListener("resize",this.handleViewportResize);
if(this.messageListenerBound){
this.windowRef.removeEventListener("message",this.handleWindowMessage);
this.messageListenerBound=false;
}
this.persistence.teardown();
this.dragResize?.detach();
this.detachIsolation?.();
this.unmountBodyAndHost();
this.hostRefs=null;
};
}
const bootstrapContentScript=()=>{
if(typeof window==="undefined"||typeof document==="undefined"||window!==window.top){
return;
}
const globalWindow=window;
globalWindow.__taboraContentScriptTeardown?.();
globalWindow.__taboraContentScriptStarted=true;
const session=new CustomizationSession(document,window);
const overlay=new FloatingOverlayController(document,window);
session.start();
void overlay.hydrate();
const stopClipboard=registerClipboardCapture({
documentRef:document,
windowRef:window,
isRuntimeAlive:isContentRuntimeAlive,
sendClipboardEvent:(payload)=>sendRuntimeMessageSafe({type:"CONTENT_CLIPBOARD_EVENT",payload}),
});
const stopCommands=subscribeContentWorkerCommands((commandType,payload,sendResponse)=>{
if(commandType==="CONTENT_PING"){
sendResponse({ok:true,payload:{alive:true}});
return false;
}
if(commandType==="CONTENT_APPLY"){
session.applyRawPayload(payload);
sendResponse({ok:true});
return false;
}
if(commandType==="CONTENT_FLOATING_OPEN"||
commandType==="CONTENT_FLOATING_CLOSE"||
commandType==="CONTENT_FLOATING_TOGGLE"){
const closeOrToggle=commandType==="CONTENT_FLOATING_CLOSE"?"close":"toggle";
const action=commandType==="CONTENT_FLOATING_OPEN"?"open":closeOrToggle;
const commandOptions=payload&&typeof payload==="object"
?{
preserveMinimized:Boolean(payload.preserveMinimized),
transient:Boolean(payload.transient),
}
:undefined;
void overlay
.toggle(action,commandOptions)
.then((outcome)=>sendResponse({ok:true,payload:outcome}))
.catch(()=>sendResponse({ok:false}));
return true;
}
return false;
});
globalWindow.__taboraContentScriptTeardown=()=>{
stopCommands();
stopClipboard();
overlay.teardown();
session.teardown();
globalWindow.__taboraContentScriptStarted=false;
};
};
bootstrapContentScript();
})();
