import { EMPTY_CUSTOMIZATION_APPLY } from "./features/customization/domain/customization-defaults.constant.js";
import { toBrowserTabPayload } from "./features/tabs/domain/tab-payload.util.js";
import { isBrowserBlockedTabUrl, isExtensionTabUrl } from "./features/tabs/domain/restricted-tab.util.js";
import { ChromeActionAdapter } from "./shared/infrastructure/chrome/chrome-action.adapter.js";
import { ChromeTabsAdapter } from "./shared/infrastructure/chrome/chrome-tabs.adapter.js";
import { ChromeRuntimeAdapter } from "./shared/infrastructure/chrome/chrome-runtime.adapter.js";
import { PREFERENCES_STORAGE_KEY, TABORA_STORAGE_KEYS } from "./shared/constants/storage-keys.constant.js";
import { StorageService } from "./shared/infrastructure/storage/storage.service.js";
import { ChromeMessenger } from "./shared/infrastructure/chrome/chrome-messenger.adapter.js";
import { ChromeScriptingAdapter } from "./shared/infrastructure/chrome/chrome-scripting.adapter.js";
import { SessionClipboardWriter } from "./features/clipboard/infrastructure/session-clipboard-writer.js";
import { CustomizationRepository } from "./features/customization/infrastructure/customization.repository.js";
import { TabMetadataRepository } from "./features/customization/infrastructure/tab-metadata.repository.js";
import { SessionsRepository } from "./features/sessions/sessions.repository.js";
import { ChromeBrowsingDataAdapter } from "./shared/infrastructure/chrome/chrome-browsing-data.adapter.js";
import { ChromeDownloadsAdapter } from "./shared/infrastructure/chrome/chrome-downloads.adapter.js";
import { ChromeHistoryAdapter } from "./shared/infrastructure/chrome/chrome-history.adapter.js";
import { ChromeWindowsAdapter } from "./shared/infrastructure/chrome/chrome-windows.adapter.js";
import { ContentDeliveryService } from "./shared/infrastructure/chrome/content-delivery.service.js";
const createSuccessResponse=(payload)=>({ok:true,payload});
const createErrorResponse=(code,message)=>({
ok:false,
error:{code,message},
});
class MessageRouter{
handlersByType=new Map();
constructor(handlers){
for(const handler of handlers){
this.handlersByType.set(handler.type,handler);
}
}
dispatch=(rawMessage,rawSender,sendResponse)=>{
const messageRecord=(rawMessage??{});
const messageType=typeof messageRecord.type==="string"?messageRecord.type:"";
const handler=this.handlersByType.get(messageType);
if(!handler){
return false;
}
const payload=messageRecord.payload&&typeof messageRecord.payload==="object"
?messageRecord.payload
:{};
const sender=(rawSender??{});
Promise.resolve()
.then(()=>handler.handle(payload,sender))
.then((responsePayload)=>sendResponse(responsePayload))
.catch((caughtError)=>sendResponse(createErrorResponse("INTERNAL_ERROR",String(caughtError))));
return true;
};
}
const createContentClipboardEventHandler=(clipboardWriter)=>({
type:"CONTENT_CLIPBOARD_EVENT",
handle:async(payload,sender)=>{
const textContent=typeof payload.text==="string"?payload.text:"";
if(!textContent.trim()){
return createSuccessResponse();
}
const captureEnabled=await clipboardWriter.isCaptureEnabled();
if(!captureEnabled){
return createSuccessResponse();
}
const rawEvent=payload.sourceEvent;
const sourceEvent=rawEvent==="cut"||rawEvent==="paste"?rawEvent:"copy";
const senderUrl=typeof sender.tab?.url==="string"?sender.tab.url:"";
const sourceUrl=typeof payload.sourceUrl==="string"?payload.sourceUrl:senderUrl;
const tabId=typeof sender.tab?.id==="number"?sender.tab.id:null;
clipboardWriter.enqueueCapture({
text:textContent,
sourceEvent,
sourceUrl,
tabId,
});
return createSuccessResponse();
},
});
const createContentFloatingReturnToPopupHandler=(tabsAdapter,actionAdapter,actionPopupSync)=>({
type:"CONTENT_FLOATING_RETURN_TO_POPUP",
handle:async(_payload,sender)=>{
const resolvedTab=sender.tab??
(await tabsAdapter.getActive());
await actionPopupSync.syncForTab(resolvedTab?.id,resolvedTab?.url??resolvedTab?.pendingUrl);
const didOpen=await actionAdapter.openPopup(resolvedTab?.windowId);
if(didOpen){
return{ok:true,payload:{reopened:true}};
}
return{
ok:false,
payload:{fallback:"toolbar_popup_restored"},
error:{code:"OPEN_POPUP_UNAVAILABLE",message:"Toolbar popup restored"},
};
},
});
const createContentGetCustomizationHandler=(customizationRepository)=>({
type:"CONTENT_GET_CUSTOMIZATION",
handle:async(payload)=>{
const href=payload.href;
if(typeof href!=="string"){
return createSuccessResponse(EMPTY_CUSTOMIZATION_APPLY);
}
const apply=await customizationRepository.getByUrl(href);
return createSuccessResponse(apply??EMPTY_CUSTOMIZATION_APPLY);
},
});
const createOriginalMetaHandler=(messageType,customizationRepository)=>({
type:messageType,
handle:async(payload)=>{
const targetUrl=payload.url;
if(typeof targetUrl!=="string"){
return createSuccessResponse();
}
await customizationRepository.reportOriginalMeta(targetUrl,{
originalTitle:messageType==="CONTENT_REPORT_ORIGINAL_TITLE"&&
typeof payload.originalTitle==="string"
?payload.originalTitle
:undefined,
originalFaviconUrl:messageType==="CONTENT_REPORT_ORIGINAL_FAVICON"&&
typeof payload.originalFaviconUrl==="string"
?payload.originalFaviconUrl
:undefined,
});
return createSuccessResponse();
},
});
const createContentReportOriginalTitleHandler=(customizationRepository)=>createOriginalMetaHandler("CONTENT_REPORT_ORIGINAL_TITLE",customizationRepository);
const createContentReportOriginalFaviconHandler=(customizationRepository)=>createOriginalMetaHandler("CONTENT_REPORT_ORIGINAL_FAVICON",customizationRepository);
const createPopupActivateTabHandler=(tabsAdapter,windowsAdapter)=>({
type:"POPUP_ACTIVATE_TAB",
handle:async(payload)=>{
const tabId=typeof payload.id==="number"?payload.id:null;
if(tabId===null){
return createErrorResponse("INVALID_REQUEST","id required");
}
await tabsAdapter.update(tabId,{active:true});
if(typeof payload.windowId==="number"){
await windowsAdapter.update(payload.windowId,{focused:true});
}
return createSuccessResponse({});
},
});
const createPopupApplyCustomizationHandler=(customizationRepository,contentDelivery)=>({
type:"POPUP_APPLY_CUSTOMIZATION",
handle:async(payload)=>{
const tabId=typeof payload.tabId==="number"?payload.tabId:null;
const targetUrl=typeof payload.url==="string"?payload.url:null;
const apply=payload.apply;
if(tabId===null||targetUrl===null||!apply){
return createErrorResponse("INVALID_REQUEST","tabId, url and apply required");
}
await customizationRepository.save(targetUrl,apply);
await contentDelivery.deliverApply(tabId,apply);
return createSuccessResponse({});
},
});
const createPopupCaptureVisibleTabHandler=(tabsAdapter,downloadsAdapter)=>({
type:"POPUP_CAPTURE_VISIBLE_TAB",
handle:async(payload)=>{
const filename=typeof payload.filename==="string"&&payload.filename.trim().length>0
?payload.filename.trim()
: `tabora-capture-${Date.now()}.png`;
try{
const captureUrl=await tabsAdapter.captureVisibleTab(undefined,{format:"png"});
if(!captureUrl){
return createErrorResponse("CAPTURE_FAILED","Unavailable");
}
const downloadId=await downloadsAdapter.startDownload({
url:captureUrl,
filename,
saveAs:false,
});
return createSuccessResponse({id:downloadId,downloadId,filename});
}
catch(caughtError){
return createErrorResponse("CAPTURE_FAILED",String(caughtError));
}
},
});
const extractOrigin=(rawUrl)=>{
try{
return new URL(rawUrl).origin;
}
catch{
return "";
}
};
const createPopupClearDomainCacheHandler=(tabsAdapter,browsingDataAdapter)=>({
type:"POPUP_CLEAR_DOMAIN_CACHE",
handle:async(payload)=>{
let origin=typeof payload.origin==="string"?payload.origin:"";
if(!origin){
const activeTabs=await tabsAdapter.query({
active:true,
currentWindow:true,
});
const activeUrl=activeTabs[0]?.url;
if(typeof activeUrl==="string"){
origin=extractOrigin(activeUrl);
}
}
if(!origin||origin==="null"){
return createErrorResponse("INVALID_ORIGIN","Origem inválida");
}
try{
await browsingDataAdapter.remove({origins:[origin]},{cache:true,cacheStorage:true,serviceWorkers:true});
}
catch(caughtError){
return createErrorResponse("CLEAR_CACHE_FAILED",String(caughtError));
}
return createSuccessResponse({origin});
},
});
const createPopupCloseTabHandler=(tabsAdapter)=>({
type:"POPUP_CLOSE_TAB",
handle:async(payload)=>{
const tabId=typeof payload.id==="number"?payload.id:null;
if(tabId===null){
return createErrorResponse("INVALID_REQUEST","id required");
}
await tabsAdapter.remove(tabId);
return createSuccessResponse({});
},
});
const createPopupDeleteSessionHandler=(sessionsRepository)=>({
type:"POPUP_DELETE_SESSION",
handle:async(payload)=>{
const sessionId=typeof payload.id==="number"?payload.id:null;
if(sessionId===null){
return createErrorResponse("INVALID_REQUEST","id required");
}
await sessionsRepository.remove(sessionId);
return createSuccessResponse({});
},
});
const createPopupDuplicateTabHandler=(tabsAdapter)=>({
type:"POPUP_DUPLICATE_TAB",
handle:async(payload)=>{
const tabId=typeof payload.id==="number"?payload.id:null;
if(tabId===null){
return createErrorResponse("INVALID_REQUEST","id required");
}
const duplicatedTab=await tabsAdapter.duplicate(tabId);
return createSuccessResponse(duplicatedTab?toBrowserTabPayload(duplicatedTab):null);
},
});
const createPopupEnsureExclusiveHandler=(tabsAdapter,messenger)=>({
type:"POPUP_ENSURE_EXCLUSIVE",
handle:async(payload)=>{
const requestedTabId=typeof payload.tabId==="number"?payload.tabId:undefined;
const targetTab=requestedTabId!==undefined
?await tabsAdapter.getById(requestedTabId)
:await tabsAdapter.getActive();
if(typeof targetTab?.id!=="number"){
return createSuccessResponse({closed:false});
}
const targetUrl=targetTab.url??targetTab.pendingUrl;
if(isExtensionTabUrl(targetUrl)||isBrowserBlockedTabUrl(targetUrl)){
return createSuccessResponse({closed:false});
}
const closeResponse=await messenger.sendContentCommand(targetTab.id,"CONTENT_FLOATING_CLOSE",{});
return createSuccessResponse({closed:closeResponse.ok});
},
});
const createPopupGetCustomizationHandler=(customizationRepository)=>({
type:"POPUP_GET_CUSTOMIZATION",
handle:async(payload)=>{
const href=payload.href;
if(typeof href!=="string"){
return createErrorResponse("INVALID_REQUEST","href required");
}
const apply=await customizationRepository.getByUrl(href);
return createSuccessResponse({apply});
},
});
const HISTORY_SEARCH_LIMIT=100;
const createPopupGetHistoryHandler=(historyAdapter)=>({
type:"POPUP_GET_HISTORY",
handle:async(payload)=>{
if(!historyAdapter.hasApi()){
return createSuccessResponse([]);
}
const queryText=typeof payload.query==="string"?payload.query:"";
const historyEntries=await historyAdapter.search({
text:queryText,
startTime:0,
maxResults:HISTORY_SEARCH_LIMIT,
});
return createSuccessResponse(historyEntries.map((historyEntry)=>({
id:historyEntry.id??"",
title:historyEntry.title??"",
url:historyEntry.url??"",
lastVisitTime:historyEntry.lastVisitTime??0,
visitCount:historyEntry.visitCount??0,
})));
},
});
const createPopupGetSessionsHandler=(sessionsRepository)=>({
type:"POPUP_GET_SESSIONS",
handle:async()=>createSuccessResponse(await sessionsRepository.getAll()),
});
const createPopupGetTabsHandler=(tabsAdapter,tabMetadataRepository)=>({
type:"POPUP_GET_TABS",
handle:async()=>{
const rawTabs=await tabsAdapter.query({});
const metadataMap=await tabMetadataRepository.getAll();
return createSuccessResponse(rawTabs.map((rawTab)=>{
const basePayload=toBrowserTabPayload(rawTab);
const metaEntry=metadataMap[basePayload.url];
return{
...basePayload,
favorite:Boolean(metaEntry?.favorite),
tags:Array.isArray(metaEntry?.tags)?metaEntry.tags:[],
note:typeof metaEntry?.note==="string"?metaEntry.note:"",
group:typeof metaEntry?.group==="string"?metaEntry.group:"",
};
}));
},
});
const createPopupOpenFloatingHandler=(tabsAdapter,floatingDelivery)=>({
type:"POPUP_OPEN_FLOATING",
handle:async(payload)=>{
const requestedTabId=typeof payload.tabId==="number"?payload.tabId:undefined;
const requestedTab=requestedTabId!==undefined
?await tabsAdapter.getById(requestedTabId)
:null;
const targetTab=requestedTab??(await tabsAdapter.getActive());
if(typeof targetTab?.id!=="number"){
return createErrorResponse("RESTRICTED_TAB","Restricted tab");
}
const commandType=payload.action==="toggle"?"CONTENT_FLOATING_TOGGLE":"CONTENT_FLOATING_OPEN";
return floatingDelivery.deliverCommand(targetTab.id,targetTab.url??targetTab.pendingUrl,commandType,targetTab.windowId,false);
},
});
const createPopupRestoreCustomizationHandler=(customizationRepository,contentDelivery)=>({
type:"POPUP_RESTORE_CUSTOMIZATION",
handle:async(payload)=>{
const tabId=typeof payload.tabId==="number"?payload.tabId:null;
const targetUrl=typeof payload.url==="string"?payload.url:null;
if(tabId===null||targetUrl===null){
return createErrorResponse("INVALID_REQUEST","tabId and url required");
}
const restoreApply=await customizationRepository.prepareRestore(targetUrl);
await contentDelivery.deliverApply(tabId,restoreApply);
return createSuccessResponse({});
},
});
const createPopupRestoreSessionHandler=(sessionsRepository,tabsAdapter)=>({
type:"POPUP_RESTORE_SESSION",
handle:async(payload)=>{
const sessionId=typeof payload.id==="number"?payload.id:null;
if(sessionId===null){
return createErrorResponse("INVALID_REQUEST","id required");
}
const sessions=await sessionsRepository.getAll();
const targetSession=sessions.find((sessionEntry)=>sessionEntry.id===sessionId);
if(!targetSession){
return createErrorResponse("NOT_FOUND","session not found");
}
const tabUrls=Array.isArray(targetSession.tabUrls)?targetSession.tabUrls:[];
for(const tabUrl of tabUrls){
if(typeof tabUrl==="string"&&tabUrl.length>0){
await tabsAdapter.create({url:tabUrl,active:false});
}
}
return createSuccessResponse({restored:tabUrls.length});
},
});
const HANDLER_SESSION_NAME_LIMIT=120;
const HANDLER_SESSION_DESC_LIMIT=400;
const createPopupSaveSessionHandler=(sessionsRepository)=>({
type:"POPUP_SAVE_SESSION",
handle:async(payload)=>{
const rawName=payload.name;
const rawTabs=payload.tabs;
if(typeof rawName!=="string"||!Array.isArray(rawTabs)){
return createErrorResponse("INVALID_REQUEST","name and tabs required");
}
const tabUrls=rawTabs
.map((rawTab)=>{
if(typeof rawTab==="string"){
return rawTab;
}
if(rawTab&&typeof rawTab==="object"&&"url" in rawTab){
return rawTab.url;
}
return undefined;
})
.filter((tabUrl)=>typeof tabUrl==="string"&&tabUrl.length>0);
const windowIds=new Set(rawTabs
.map((rawTab)=>rawTab&&typeof rawTab==="object"&&"windowId" in rawTab
?rawTab.windowId
:undefined)
.filter((windowId)=>typeof windowId==="number"));
const session={
id:Date.now(),
name:rawName.slice(0,HANDLER_SESSION_NAME_LIMIT),
description:typeof payload.description==="string"
?payload.description.slice(0,HANDLER_SESSION_DESC_LIMIT)
:"",
tabs:tabUrls.length,
tabUrls,
windows:windowIds.size||1,
date:new Date().toLocaleString("pt-BR",{
day:"2-digit",
month:"short",
hour:"2-digit",
minute:"2-digit",
}),
tags:[],
};
await sessionsRepository.create(session);
return createSuccessResponse({session});
},
});
const createPopupTogglePinHandler=(tabsAdapter)=>({
type:"POPUP_TOGGLE_PIN",
handle:async(payload)=>{
const tabId=typeof payload.id==="number"?payload.id:null;
if(tabId===null||typeof payload.pinned!=="boolean"){
return createErrorResponse("INVALID_REQUEST","id and pinned required");
}
await tabsAdapter.update(tabId,{pinned:payload.pinned});
return createSuccessResponse({});
},
});
const createPopupUpdateSessionHandler=(sessionsRepository)=>({
type:"POPUP_UPDATE_SESSION",
handle:async(payload)=>{
const sessionId=typeof payload.id==="number"?payload.id:null;
if(sessionId===null){
return createErrorResponse("INVALID_REQUEST","id required");
}
const sessions=await sessionsRepository.getAll();
const existing=sessions.find((sessionEntry)=>sessionEntry.id===sessionId);
if(!existing){
return createErrorResponse("NOT_FOUND","session not found");
}
const updatedSessions=await sessionsRepository.update(sessionId,{
name:typeof payload.name==="string"?payload.name:undefined,
description:typeof payload.description==="string"?payload.description:undefined,
});
const updatedSession=updatedSessions.find((sessionEntry)=>sessionEntry.id===sessionId);
return createSuccessResponse({session:updatedSession??existing});
},
});
const registerActionClickedListener=(floatingDelivery)=>{
ChromeActionAdapter.getInstance().subscribeActionClicked(async(tabRecord)=>{
const typedTab=tabRecord;
if(typeof typedTab?.id!=="number"){
return;
}
await floatingDelivery.deliverCommand(typedTab.id,typedTab.url??typedTab.pendingUrl,"CONTENT_FLOATING_TOGGLE",typedTab.windowId,true);
});
};
const TOGGLE_FLOATING_COMMAND="toggle-floating";
const registerCommandListener=(floatingDelivery,broadcaster)=>{
const tabsAdapter=ChromeTabsAdapter.getInstance();
ChromeActionAdapter.getInstance().subscribeCommand(async(commandName,tabRecord)=>{
if(commandName!==TOGGLE_FLOATING_COMMAND){
return;
}
const typedTab=tabRecord;
const targetTab=typeof typedTab?.id==="number"
?typedTab
:await tabsAdapter.getActive();
if(typeof targetTab?.id!=="number"){
return;
}
const commandResponse=await floatingDelivery.deliverCommand(targetTab.id,targetTab.url??targetTab.pendingUrl,"CONTENT_FLOATING_TOGGLE",targetTab.windowId,true);
const responsePayload=commandResponse.payload;
if(commandResponse.ok&&responsePayload?.mode&&responsePayload.mode!=="closed"){
broadcaster.pushEvent("PUSH_CLOSE_POPUP",{tabId:targetTab.id});
}
});
};
const registerRuntimeConnectListener=(broadcaster)=>{
ChromeRuntimeAdapter.getInstance().subscribeConnections((rawPort)=>{
broadcaster.registerPort(rawPort);
});
};
const TAB_SWITCH_DEBOUNCE_MS=60;
const registerTabEventsListener=(broadcaster,actionPopupSync,customizationRepository,contentDelivery,clipboardWriter,floatingDelivery)=>{
const tabsAdapter=ChromeTabsAdapter.getInstance();
const storage=StorageService.getInstance();
let activationTimer=null;
let activationSeq=0;
const handlePersistentTabSwitch=async(tabId,windowId,seq)=>{
const[prefs,floatingState,activeMap]=await Promise.all([
storage.get(PREFERENCES_STORAGE_KEY,null),
storage.get(TABORA_STORAGE_KEYS.floatingState,null),
storage.get(TABORA_STORAGE_KEYS.floatingActiveTabId,{},{area:"session"}),
]);
if(seq!==activationSeq){
return;
}
if(!prefs?.floatingPersistentTab||floatingState?.mode!=="normal"){
return;
}
const windowKey=String(windowId);
const previousTabId=activeMap[windowKey];
if(typeof previousTabId==="number"&&previousTabId!==tabId){
void floatingDelivery.detachTransient(previousTabId);
}
const activeTab=await tabsAdapter.getById(tabId);
if(seq!==activationSeq){
return;
}
const tabUrl=activeTab?.url??activeTab?.pendingUrl;
if(isExtensionTabUrl(tabUrl)||isBrowserBlockedTabUrl(tabUrl)){
if(windowKey in activeMap){
const nextMap={...activeMap};
delete nextMap[windowKey];
await storage.set(TABORA_STORAGE_KEYS.floatingActiveTabId,nextMap,{area:"session"});
}
return;
}
const deliveryOutcome=await floatingDelivery.deliverCommand(tabId,tabUrl,"CONTENT_FLOATING_OPEN",windowId,false,{preserveMinimized:true});
if(seq!==activationSeq&&deliveryOutcome.ok){
void floatingDelivery.detachTransient(tabId);
}
};
void tabsAdapter.query({active:true}).then((activeTabs)=>{
for(const activeTab of activeTabs){
void actionPopupSync.syncForTab(activeTab.id,activeTab.url??activeTab.pendingUrl);
}
});
tabsAdapter.subscribeEvents({
onCreated:()=>broadcaster.notifyTabsChanged(),
onRemoved:(tabId)=>{
void clipboardWriter.removeTabEntries(tabId);
broadcaster.notifyTabsChanged();
},
onMoved:()=>broadcaster.notifyTabsChanged(),
onAttached:()=>broadcaster.notifyTabsChanged(),
onDetached:()=>broadcaster.notifyTabsChanged(),
onActivated:async(activeDetails)=>{
const activeTab=await tabsAdapter.getById(activeDetails.tabId);
await actionPopupSync.syncForTab(activeDetails.tabId,activeTab?.url??activeTab?.pendingUrl);
const seq=++activationSeq;
if(activationTimer!==null){
clearTimeout(activationTimer);
}
activationTimer=setTimeout(()=>{
activationTimer=null;
void handlePersistentTabSwitch(activeDetails.tabId,activeDetails.windowId,seq);
},TAB_SWITCH_DEBOUNCE_MS);
},
onUpdated:async(tabId,changeDetails,tabRecord)=>{
const typedTab=tabRecord;
const resolvedUrl=(typeof changeDetails.url==="string"?changeDetails.url:undefined)??
typedTab?.url??
typedTab?.pendingUrl;
if(changeDetails.url!==undefined||changeDetails.status!==undefined){
void actionPopupSync.syncForTab(tabId,resolvedUrl);
}
if(changeDetails.status==="complete"&&typedTab?.url){
const apply=await customizationRepository.getByUrl(typedTab.url);
if(apply){
void contentDelivery.deliverApply(tabId,apply);
}
}
if(changeDetails.pinned!==undefined||
changeDetails.title!==undefined||
changeDetails.status){
broadcaster.notifyTabsChanged();
}
},
});
};
const NORMAL_POPUP_PATH="popup.html";
const RESTRICTED_POPUP_PATH="popup.html?restricted=1";
class ActionPopupSyncService{
actionAdapter=ChromeActionAdapter.getInstance();
syncForTab=async(tabId,tabUrl)=>{
if(typeof tabId!=="number"){
return;
}
if(!tabUrl||!tabUrl.trim()){
await this.actionAdapter.setPopup(tabId,NORMAL_POPUP_PATH);
return;
}
const popupPath=isExtensionTabUrl(tabUrl)?RESTRICTED_POPUP_PATH:NORMAL_POPUP_PATH;
await this.actionAdapter.setPopup(tabId,popupPath);
};
openNormalPopup=async(tabId,windowId)=>{
await this.actionAdapter.setPopup(tabId,NORMAL_POPUP_PATH);
await this.actionAdapter.openPopup(windowId);
};
openRestrictedFallbackPopup=async(tabId,windowId)=>{
await this.actionAdapter.setPopup(tabId,RESTRICTED_POPUP_PATH);
await this.actionAdapter.openPopup(windowId);
};
}
const CONTENT_INJECT_RETRY_DELAYS_MS=[60,120];
const isFloatingMountConfirmed=(commandType,payload)=>{
if(commandType==="CONTENT_FLOATING_OPEN"){
return payload?.mounted===true;
}
if(payload?.mode&&payload.mode!=="closed"){
return payload.mounted===true;
}
return true;
};
class FloatingDeliveryService{
messenger=ChromeMessenger.getInstance();
scripting=ChromeScriptingAdapter.getInstance();
storage=StorageService.getInstance();
actionPopupSync;
constructor(actionPopupSync){
this.actionPopupSync=actionPopupSync;
}
syncActiveTabRecord=async(windowId,tabId,payload)=>{
if(windowId===undefined){
return;
}
const activeMap=await this.storage.get(TABORA_STORAGE_KEYS.floatingActiveTabId,{},{area:"session"});
const windowKey=String(windowId);
if(payload?.mounted===true){
if(activeMap[windowKey]===tabId){
return;
}
await this.storage.set(TABORA_STORAGE_KEYS.floatingActiveTabId,{...activeMap,[windowKey]:tabId},{area:"session"});
return;
}
if(payload?.mode==="closed"&&windowKey in activeMap){
const nextMap={...activeMap};
delete nextMap[windowKey];
await this.storage.set(TABORA_STORAGE_KEYS.floatingActiveTabId,nextMap,{
area:"session",
});
}
};
detachTransient=async(tabId)=>{
try{
await this.messenger.sendContentCommand(tabId,"CONTENT_FLOATING_CLOSE",{
transient:true,
});
}
catch{}
};
deliverCommand=async(tabId,tabUrl,commandType,windowId,allowPopupFallback=true,payload={})=>{
if(isExtensionTabUrl(tabUrl)){
if(allowPopupFallback){
await this.actionPopupSync.openRestrictedFallbackPopup(tabId,windowId);
}
return createErrorResponse("RESTRICTED_TAB","Restricted extension tab");
}
if(isBrowserBlockedTabUrl(tabUrl)){
if(allowPopupFallback){
await this.actionPopupSync.openNormalPopup(tabId,windowId);
}
else{
await this.actionPopupSync.syncForTab(tabId,tabUrl);
}
return createErrorResponse("INJECTION_BLOCKED","Browser blocks floating panel on this page");
}
const firstAttempt=await this.messenger.sendContentCommand(tabId,commandType,payload);
if(firstAttempt.ok){
const attemptPayload=firstAttempt.payload;
if(!isFloatingMountConfirmed(commandType,attemptPayload)){
return createErrorResponse("CONTENT_UNAVAILABLE","Floating panel failed to mount");
}
await this.syncActiveTabRecord(windowId,tabId,attemptPayload);
return createSuccessResponse({
tabId,
mode:attemptPayload?.mode,
mounted:Boolean(attemptPayload?.mounted),
payload:firstAttempt.payload,
});
}
const injected=await this.scripting.injectFiles(tabId,["content.js"]);
if(!injected){
return createErrorResponse("INJECTION_BLOCKED","Content script injection blocked or unavailable");
}
let lastErrorMessage;
for(const retryDelayMs of CONTENT_INJECT_RETRY_DELAYS_MS){
await new Promise((resolve)=>setTimeout(resolve,retryDelayMs));
const retryAttempt=await this.messenger.sendContentCommand(tabId,commandType,payload);
if(retryAttempt.ok){
const retryPayload=retryAttempt.payload;
if(!isFloatingMountConfirmed(commandType,retryPayload)){
return createErrorResponse("CONTENT_UNAVAILABLE","Floating panel failed to mount");
}
await this.syncActiveTabRecord(windowId,tabId,retryPayload);
return createSuccessResponse({
tabId,
mode:retryPayload?.mode,
mounted:Boolean(retryPayload?.mounted),
payload:retryAttempt.payload,
});
}
lastErrorMessage=retryAttempt.error?.message;
if(retryAttempt.error?.code!=="CONTENT_UNAVAILABLE"){
break;
}
}
return createErrorResponse("CONTENT_UNAVAILABLE",lastErrorMessage??"Content script unavailable");
};
}
class PopupEventBroadcasterService{
ports=new Set();
registerPort=(rawPort)=>{
const port=rawPort;
if(port?.name!=="POPUP_EVENTS"){
return;
}
this.ports.add(port);
port.onDisconnect?.addListener(()=>{
this.ports.delete(port);
});
};
pushEvent=(eventType,payload)=>{
for(const port of this.ports){
try{
port.postMessage?.({type:eventType,payload});
}
catch{
this.ports.delete(port);
}
}
};
notifyTabsChanged=()=>{
this.pushEvent("PUSH_TABS_CHANGED",{at:Date.now()});
};
}
const bootstrapBackgroundWorker=()=>{
const runtimeAdapter=ChromeRuntimeAdapter.getInstance();
const tabsAdapter=ChromeTabsAdapter.getInstance();
const windowsAdapter=ChromeWindowsAdapter.getInstance();
const actionAdapter=ChromeActionAdapter.getInstance();
const historyAdapter=ChromeHistoryAdapter.getInstance();
const browsingDataAdapter=ChromeBrowsingDataAdapter.getInstance();
const downloadsAdapter=ChromeDownloadsAdapter.getInstance();
const messenger=ChromeMessenger.getInstance();
const contentDelivery=ContentDeliveryService.getInstance();
const customizationRepository=CustomizationRepository.getInstance();
const tabMetadataRepository=TabMetadataRepository.getInstance();
const sessionsRepository=SessionsRepository.getInstance();
const clipboardWriter=SessionClipboardWriter.getInstance();
const broadcaster=new PopupEventBroadcasterService();
const actionPopupSync=new ActionPopupSyncService();
const floatingDelivery=new FloatingDeliveryService(actionPopupSync);
const router=new MessageRouter([
createPopupGetTabsHandler(tabsAdapter,tabMetadataRepository),
createPopupActivateTabHandler(tabsAdapter,windowsAdapter),
createPopupCloseTabHandler(tabsAdapter),
createPopupTogglePinHandler(tabsAdapter),
createPopupDuplicateTabHandler(tabsAdapter),
createPopupGetCustomizationHandler(customizationRepository),
createPopupApplyCustomizationHandler(customizationRepository,contentDelivery),
createPopupRestoreCustomizationHandler(customizationRepository,contentDelivery),
createPopupSaveSessionHandler(sessionsRepository),
createPopupGetSessionsHandler(sessionsRepository),
createPopupRestoreSessionHandler(sessionsRepository,tabsAdapter),
createPopupUpdateSessionHandler(sessionsRepository),
createPopupDeleteSessionHandler(sessionsRepository),
createPopupGetHistoryHandler(historyAdapter),
createPopupClearDomainCacheHandler(tabsAdapter,browsingDataAdapter),
createPopupCaptureVisibleTabHandler(tabsAdapter,downloadsAdapter),
createPopupOpenFloatingHandler(tabsAdapter,floatingDelivery),
createPopupEnsureExclusiveHandler(tabsAdapter,messenger),
createContentGetCustomizationHandler(customizationRepository),
createContentReportOriginalTitleHandler(customizationRepository),
createContentReportOriginalFaviconHandler(customizationRepository),
createContentClipboardEventHandler(clipboardWriter),
createContentFloatingReturnToPopupHandler(tabsAdapter,actionAdapter,actionPopupSync),
]);
runtimeAdapter.subscribeMessages(router.dispatch);
registerRuntimeConnectListener(broadcaster);
registerActionClickedListener(floatingDelivery);
registerCommandListener(floatingDelivery,broadcaster);
registerTabEventsListener(broadcaster,actionPopupSync,customizationRepository,contentDelivery,clipboardWriter,floatingDelivery);
};
bootstrapBackgroundWorker();
