'use client'
import {useState,type FormEvent} from 'react'
import {supabase} from '@/lib/supabase'
import {amount} from '@/lib/amount'
import type {P2PCycle} from '@/types'

export function BankFee({cycle,orders,onSaved}:{cycle:P2PCycle;orders:{id:string;order_ref:string}[];onSaved:()=>Promise<void>}) {
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=e.currentTarget,fields=new FormData(form)
    const fee=amount(String(fields.get('amount')||''),2)
    if(!fee || Number(fee)<=0){setMessage('Ingresa el cargo pagado en el banco.');return}
    setBusy(true)
    try{
      const {error}=await supabase.from('p2p_bank_fees').insert({trade_id:fields.get('order'),cycle_id:cycle.id,
        user_id:cycle.user_id,amount:fee,reference:String(fields.get('reference')||'').trim()})
      if(error){setMessage(error.code==='23505'?'Esta orden ya tiene un cargo bancario.':error.message);return}
      form.reset()
      await onSaved()
      setMessage('Cargo registrado y saldo actualizado.')
    }catch{setMessage('Recarga para comprobar el registro antes de repetirlo.')}
    finally{setBusy(false)}
  }
  return <details><summary className="cursor-pointer text-sm text-gray-300">Registrar cargo bancario externo</summary>
    <form className="grid sm:grid-cols-2 gap-3 py-4" onSubmit={save}>
      <p className="sm:col-span-2 text-sm text-gray-400">Usa el total de cargos bancarios adicionales de una orden. Excluye cargos ya incluidos en el importe registrado.</p>
      <label>Orden<select className="block w-full p-2 rounded bg-gray-800" name="order" required>{orders.map(o=><option key={o.id} value={o.id}>{o.order_ref}</option>)}</select></label>
      <label>Cargo en {cycle.fiat}<input className="block w-full" name="amount" inputMode="decimal" required/></label>
      <label>Referencia bancaria<input className="block w-full" name="reference" maxLength={120} required/></label>
      <button className="action self-end" disabled={busy}>Guardar cargo</button>
      {message&&<p role="status">{message}</p>}
    </form></details>
}
