const isRecordObject=(candidate)=>typeof candidate==="object"&&candidate!==null;
const isVersionedEnvelope=(candidate)=>isRecordObject(candidate)&&
typeof candidate.__version==="number"&&
"payload" in candidate;
export const areStorageValuesEqual=(leftValue,rightValue)=>{
if(Object.is(leftValue,rightValue)){
return true;
}
if(typeof leftValue!==typeof rightValue||leftValue===null||rightValue===null){
return false;
}
if(typeof leftValue!=="object"){
return false;
}
try{
return JSON.stringify(leftValue)===JSON.stringify(rightValue);
}
catch{
return false;
}
};
export const unwrapStoredValue=(rawStored,fallbackValue,options)=>{
if(rawStored===undefined){
return fallbackValue;
}
const targetVersion=options?.version;
if(isVersionedEnvelope(rawStored)){
if(targetVersion===undefined||rawStored.__version===targetVersion){
return rawStored.payload;
}
if(options?.migrate){
return options.migrate(rawStored.payload,rawStored.__version);
}
return fallbackValue;
}
if(targetVersion!==undefined&&options?.migrate){
return options.migrate(rawStored,0);
}
return rawStored;
};
export const wrapValueForStorage=(nextValue,options)=>{
if(options?.version!==undefined){
return{
__version:options.version,
payload:nextValue,
};
}
return nextValue;
};
