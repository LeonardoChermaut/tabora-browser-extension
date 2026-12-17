import { BROWSER_BLOCKED_TAB_URL_PREFIXES, EXTENSION_TAB_URL_PREFIXES, RESTRICTED_TAB_HOST_PATHS, RESTRICTED_TAB_HOSTNAMES, } from "../../../shared/constants/restricted-tabs.constant.js";
export const isExtensionTabUrl=(tabUrl)=>{
if(!tabUrl||!tabUrl.trim()){
return false;
}
const normalizedUrl=tabUrl.trim().toLowerCase();
return EXTENSION_TAB_URL_PREFIXES.some((prefix)=>normalizedUrl.startsWith(prefix));
};
export const isBrowserBlockedTabUrl=(tabUrl)=>{
if(!tabUrl||!tabUrl.trim()){
return false;
}
const normalizedUrl=tabUrl.trim().toLowerCase();
if(BROWSER_BLOCKED_TAB_URL_PREFIXES.some((prefix)=>normalizedUrl.startsWith(prefix))){
return true;
}
try{
const parsedUrl=new URL(normalizedUrl);
if(RESTRICTED_TAB_HOSTNAMES.includes(parsedUrl.hostname)){
return true;
}
return RESTRICTED_TAB_HOST_PATHS.some((rule)=>parsedUrl.hostname===rule.hostname&&parsedUrl.pathname.startsWith(rule.pathPrefix));
}
catch{
return false;
}
};
export const isRestrictedTabUrl=(tabUrl)=>isExtensionTabUrl(tabUrl);
