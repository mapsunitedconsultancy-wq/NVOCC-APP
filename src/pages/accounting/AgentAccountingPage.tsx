import { usePermission } from '../../utils/usePermission';
import { ledgerCurrency, ledgerTotalsByCurrency, runningBalances, wireType } from '../../lib/agentLedger';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { AgentTransaction } from '../../types';
import { Coins, Plus, Printer, CheckCircle2, AlertTriangle, ArrowRightLeft, DollarSign } from 'lucide-react';
import { formatINR, formatUSD, formatEUR } from '../../utils/formatters';
import { Modal } from '../../components/common/Modal';
import { formatDateStandard } from '../../utils/systemClock';
import { getToday } from '../../lib/time';
import { companyRateFor, fxNote } from '../../lib/companyFx';
import { noRateMessage } from '../../lib/exchangeRates';

export const AgentAccountingPage: React.FC = () => {
  const { parties, agentTransactions, addAgentTransaction, reconcileTransaction, setActivePrintDoc, showToast, invoices, exchangeRates } = useApp();
  const perm = usePermission();

  const agents = parties.filter(p => p.type === 'Overseas Agent' && !p.deleted_at && !p.isSelf);
  const [selectedAgentId, setSelectedAgentId] = useState(agents[0]?.id || '');

  const agent = parties.find(p => p.id === selectedAgentId) || agents[0];
  const agentCode = (agent?.code || '').toUpperCase();
  const agentTx = agent ? agentTransactions.filter(t => t.agentId === agent.id) : [];
  // Fix 9 D23: the agent's ledger currency (from its own entries); a first wire picks it in the form
  const ledgerCcy = ledgerCurrency(agentTx);
  const [settleCcy, setSettleCcy] = useState<AgentTransaction['currency']>('USD');
  const agentCurrency = ledgerCcy || settleCcy;
  const balances = runningBalances(agentTx);
  const [wireDirection, setWireDirection] = useState<'received' | 'paid'>('received');

  // Settlement Dialog
  const [showSettlement, setShowSettlement] = useState(false);
  const [settleAmount, setSettleAmount] = useState<number>(0);
  // B5: the default rate is the company rate (the rate its own invoices use) for this agent's currency; the user may still edit it
  const companyFx = companyRateFor(agentCurrency, invoices, exchangeRates);
  const [settleFxEdit, setSettleFxEdit] = useState<number | null>(null);
  const settleFx = settleFxEdit ?? companyFx.rate;
  const setSettleFx = (v: number) => setSettleFxEdit(v);
  const [swiftRef, setSwiftRef] = useState('');

  // Fix 11 F6: totals per currency (USD and EUR are never added together), each with its own entries' rates
  const ccyTotals = ledgerTotalsByCurrency(agentTx as any[]);
  const mainTotal = ccyTotals.find(t => t.currency === agentCurrency) || ccyTotals[0];
  const netBalance = mainTotal ? mainTotal.net : 0;
  const amt2 = (n: number) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const handlePrintStatement = () => {
    if (!agent) return;
    setActivePrintDoc({
      type: 'STATEMENT',
      data: {
        agentName: agent.name,
        currency: agentCurrency,
        balance: ccyTotals.length > 0 ? ccyTotals.map(t => `${t.currency} ${amt2(Math.abs(t.net))} (${t.net >= 0 ? 'Credit' : 'Debit'})`).join(' · ') : '0.00',
        transactions: agentTx,
        runningBalances: balances
      }
    });
  };

  const handleConfirmSettlement = () => {
    if (!agent) return;
    const currency = (ledgerCcy || settleCcy) as AgentTransaction['currency'];
    if (!(Number(settleAmount) > 0)) { showToast('error', 'Amount needed', 'Enter the wire amount.'); return; }
    if (!swiftRef.trim()) { showToast('error', 'Reference needed', 'Enter the bank wire reference (UTR / SWIFT ref) from the bank advice.'); return; }
    // A5: an agent wire is in a foreign currency — it needs a rate to book the INR value (no silent 84.25).
    if (!(Number(settleFx) > 0)) { showToast('error', `${currency} Rate Not Set`, noRateMessage(currency)); return; }
    const amountINR = Math.round(settleAmount * settleFx);

    const newTx: AgentTransaction = {
      id: 'tx-' + Date.now(),
      agentId: agent.id,
      date: formatDateStandard(getToday()),
      // F5: money received from the agent reduces what the agent owes, so it is booked on the credit side.
      // Fix 9 D23: a wire we send to the agent is booked on the debit side ("Paid to agent").
      type: wireType(wireDirection),
      description: `${wireDirection === 'paid' ? 'Wire paid to agent' : 'Wire received from agent'} (Ref: ${swiftRef.trim()})`,
      shipmentId: 'SETTLEMENT-SWIFT',
      hblNo: 'DIRECT-WIRE',
      currency,
      amount: settleAmount,
      fxRate: settleFx,
      amountINR,
      status: 'Matched',
      reconciledDate: formatDateStandard(getToday())
    };

    addAgentTransaction(newTx);
    setShowSettlement(false);
    showToast('success', 'Recorded', `${wireDirection === 'paid' ? 'Paid to agent' : 'Received from agent'}: ${currency} ${settleAmount} (₹${amountINR.toLocaleString('en-IN')})`);
  };

  // No overseas agent in this company yet: show a plain empty screen instead of failing
  if (!agent) {
    return (
      <div className="space-y-4 text-xs">
        <div className="pb-3 border-b border-[#1C2D4A]">
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Coins className="w-6 h-6 text-[#E88B2A]" />
            Multi-Currency Overseas Agent Accounting
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Inter-company ledger reconciliation, freight profit splits, and SWIFT wire settlements
          </p>
        </div>
        <div className="p-8 rounded-xl bg-[#0F1D33] border border-[#26395A] text-center text-[#A8A299]">
          <p className="font-semibold text-[#F4EFE6]">No overseas agents yet</p>
          <p className="mt-1 text-[11px]">Add a party of type &ldquo;Overseas Agent&rdquo; in Party Master and its ledger will appear here.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Coins className="w-6 h-6 text-[#E88B2A]" />
            Multi-Currency Overseas Agent Accounting
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Inter-company ledger reconciliation, freight profit splits, and SWIFT wire settlements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            {...perm.btn('agent.settle')}
            onClick={() => setShowSettlement(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-emerald-400 border border-[#26395A] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            Record Wire Settlement
          </button>
          <button
            onClick={handlePrintStatement}
            className="flex items-center gap-1.5 px-3.5 py-1.5 font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Printer className="w-4 h-4" />
            Generate Monthly Statement PDF
          </button>
        </div>
      </div>

      {/* Agent Selector & KPI summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider">Select Partner Agent</span>
          <select
            value={agent.id}
            onChange={e => setSelectedAgentId(e.target.value)}
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] mt-2 font-semibold"
          >
            {agents.map(a => (
              <option key={a.id} value={a.id}>{a.name} ({a.city}, {a.country})</option>
            ))}
          </select>
        </div>

        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider">Ledger Net Position</span>
          <p className="text-xl font-bold font-mono text-emerald-400 mt-1">
            {ccyTotals.length === 0 ? `0.00 ${agentCurrency}` : ccyTotals.map(t => `${t.net >= 0 ? '+' : ''}${amt2(t.net)} ${t.currency}`).join(' · ')}
          </p>
          <div className="text-[10px] text-zinc-400 mt-0.5 space-y-0.5" data-agent-ccy-totals>
            {ccyTotals.length === 0 && <p>{fxNote(companyFx).replace('USD 1', `${agentCurrency} 1`)}</p>}
            {ccyTotals.map(t => (
              <p key={t.currency}>
                {t.currency}: credits − debits{t.netINR !== null ? ` = ${formatINR(Math.abs(t.netINR))} at the booked rate${t.rates.length > 1 ? 's' : ''}${t.rates.length ? ` (${t.rates.map(r => `₹${amt2(r)}`).join(', ')})` : ''}` : ' · an entry has no booked rate'}
              </p>
            ))}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider">Reconciliation Status</span>
          <div className="flex items-center gap-2 mt-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span className="font-bold text-sm text-[#F4EFE6]">
              {agentTx.filter(t => t.status === 'Matched').length} / {agentTx.length} Reconciled
            </span>
          </div>
          <p className="text-[10px] text-zinc-400 mt-0.5">{agentTx.filter(t => t.status !== 'Matched').length} pending confirmation</p>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
              <tr>
                <th className="p-3">Date</th>
                <th className="p-3">Description</th>
                <th className="p-3">Job / HBL Ref</th>
                <th className="p-3 text-right">Debit (owed)</th>
                <th className="p-3 text-right">Credit (received)</th>
                <th className="p-3 text-right">Balance</th>
                <th className="p-3 text-right">Fx Rate</th>
                <th className="p-3 text-right">Amount (INR)</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] font-mono">
              {agentTx.map((tx, txIdx) => (
                <tr key={tx.id} className="hover:bg-[#16263F]/40 transition-colors">
                  <td className="p-3 font-sans text-zinc-400">{tx.date}</td>
                  <td className="p-3 font-sans font-medium text-[#F4EFE6]">{tx.description}</td>
                  <td className="p-3 text-[#E88B2A]">{tx.hblNo}</td>
                  <td className="p-3 text-right font-bold text-rose-400">
                    {tx.type === 'Debit' ? `${tx.currency} ${Number(tx.amount || 0).toFixed(2)}` : '-'}
                  </td>
                  <td className="p-3 text-right font-bold text-emerald-400">
                    {tx.type === 'Credit' ? `${tx.currency} ${Number(tx.amount || 0).toFixed(2)}` : '-'}
                  </td>
                  <td className={`p-3 text-right font-bold ${balances[txIdx] >= 0 ? 'text-emerald-300' : 'text-rose-300'}`} data-agent-running-balance>
                    {amt2(balances[txIdx])} {String((tx as any).currency || '')}
                  </td>
                  <td className="p-3 text-right text-zinc-400">{tx.fxRate}</td>
                  <td className="p-3 text-right font-bold text-[#F4EFE6]">{formatINR(tx.amountINR)}</td>
                  <td className="p-3 font-sans">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                        tx.status === 'Matched'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : 'bg-amber-950 text-amber-300 border border-amber-800'
                      }`}
                    >
                      {tx.status}
                    </span>
                  </td>
                  <td className="p-3 text-right font-sans">
                    {tx.status !== 'Matched' && (
                      <button
                        onClick={() => reconcileTransaction(tx.id)}
                        className="px-2 py-0.5 rounded bg-[#16263F] hover:bg-[#1D3251] text-emerald-400 border border-[#26395A] font-semibold text-[10px]"
                      >
                        Match
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* SWIFT Settlement Modal */}
      {showSettlement && (
        <Modal
          isOpen={true}
          onClose={() => setShowSettlement(false)}
          title={`Record Wire Settlement: ${agent.name}`}
          subtitle="Record outgoing/incoming telegraphic transfer with FX rate conversion"
          maxWidth="md"
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Direction</label>
              <select value={wireDirection} onChange={e => setWireDirection(e.target.value as any)} className="w-full mb-2 bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" data-wire-direction>
                <option value="received">Received from agent (credit)</option>
                <option value="paid">Paid to agent (debit)</option>
              </select>
              {ledgerCcy ? (
                <p className="text-[10px] text-[#A8A299] mb-1">Ledger currency: <strong className="text-[#F4EFE6]">{ledgerCcy}</strong> (from this agent's entries)</p>
              ) : (
                <div className="mb-2">
                  <label className="block text-[#A8A299] mb-1 font-semibold">Ledger currency (first entry for this agent)</label>
                  <select value={settleCcy} onChange={e => setSettleCcy(e.target.value as any)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" data-settle-currency>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="JPY">JPY</option>
                  </select>
                </div>
              )}
              <label className="block text-[#A8A299] mb-1 font-semibold">Settlement Amount ({agentCurrency})</label>
              <input
                type="number"
                value={settleAmount}
                onChange={e => setSettleAmount(Number(e.target.value))}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">FX Conversion Rate (to INR) — {fxNote(companyFx).replace('USD 1', `${agentCurrency} 1`)}; edit if needed</label>
              <input
                type="number"
                step="0.01"
                value={settleFx || ''}
                placeholder="Not set — add a rate in Settings > Exchange Rates"
                onChange={e => setSettleFx(Number(e.target.value))}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Bank SWIFT Wire Reference UTR</label>
              <input
                type="text"
                value={swiftRef}
                onChange={e => setSwiftRef(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] text-right font-mono">
              <span className="text-[#A8A299] font-sans">Equivalent Book Value: </span>
              <strong className="text-emerald-400 text-sm ml-1">{formatINR(Math.round(settleAmount * settleFx))}</strong>
            </div>
            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button onClick={() => setShowSettlement(false)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">
                Cancel
              </button>
              <button
                onClick={handleConfirmSettlement}
                className="px-4 py-1.5 rounded font-bold bg-emerald-500 hover:bg-emerald-600 text-slate-950"
              >
                Confirm Wire Settlement
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
