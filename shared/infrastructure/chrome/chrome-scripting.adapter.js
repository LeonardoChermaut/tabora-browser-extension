export class ChromeScriptingAdapter{
static instance=null;
constructor(){}
static getInstance=()=>{
if(!ChromeScriptingAdapter.instance){
ChromeScriptingAdapter.instance=new ChromeScriptingAdapter();
}
return ChromeScriptingAdapter.instance;
};
hasApi=()=>typeof chrome!=="undefined"&&Boolean(chrome.scripting?.executeScript);
executeFunction=async(injection)=>{
if(!this.hasApi()){
return undefined;
}
const scriptResults=await chrome.scripting.executeScript({
target:{tabId:injection.tabId,frameIds:injection.frameIds},
world:injection.world,
func:injection.func,
args:injection.args,
});
return scriptResults?.[0]?.result;
};
injectFiles=async(tabId,scriptFiles,world)=>{
if(!this.hasApi()){
return false;
}
try{
await chrome.scripting.executeScript({
target:{tabId},
files:scriptFiles,
world,
});
return true;
}
catch{
return false;
}
};
}
