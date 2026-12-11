export async function api<T=Record<string,unknown>>(url:string,options:RequestInit={}):Promise<T>{
  const response=await fetch(url,{cache:'no-store',...options,headers:{'Content-Type':'application/json',...options.headers}});
  const data=await response.json();if(!response.ok)throw new Error(data.error||'The request could not be completed.');return data as T;
}
export const send=<T=Record<string,unknown>>(url:string,value:unknown,method='POST')=>api<T>(url,{method,body:JSON.stringify(value)});
export const dateLabel=(value:string)=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
