'use client';
type Props={types:Map<string,string>;values:Map<string,string>;change:(next:Map<string,string>)=>void};
// Require an explicit boolean choice so false and missing stay distinct.
export function WorkflowInputs({types,values,change}:Props) {
  return <div className="flex flex-wrap gap-2">
    {[...types].map(([name,type])=>{
      const value=values.get(name)??'';
      const set=(raw:string)=>change(new Map(values).set(name,raw));
      return <label key={name}>{name} · {type}
        {type==='boolean'?<select className="block bg-slate-950 p-1" value={value} onChange={e=>set(e.target.value)}>
          <option value="">—</option><option>true</option><option>false</option>
        </select>:<input className="block bg-slate-950 p-1" type={type==='number'?'number':'text'} step={type==='number'?'any':undefined} value={value} onChange={e=>set(e.target.value)}/>}
      </label>;
    })}
  </div>;
}
