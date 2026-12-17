export class ChromeApiError extends Error{
code;
constructor(code,message){
super(message);
this.name="ChromeApiError";
this.code=code;
}
}
