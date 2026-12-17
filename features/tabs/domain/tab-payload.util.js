export const toBrowserTabPayload=(rawTab)=>({
id:typeof rawTab.id==="number"?rawTab.id:0,
url:typeof rawTab.url==="string"?rawTab.url:"",
title:typeof rawTab.title==="string"?rawTab.title:"",
index:typeof rawTab.index==="number"?rawTab.index:0,
windowId:typeof rawTab.windowId==="number"?rawTab.windowId:0,
active:Boolean(rawTab.active),
pinned:Boolean(rawTab.pinned),
favIconUrl:typeof rawTab.favIconUrl==="string"?rawTab.favIconUrl:"",
});
