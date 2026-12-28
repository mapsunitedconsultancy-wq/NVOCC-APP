import { isIndianParty, newPartyCode, partiesNamed, sameNameQuestion } from '../../lib/partyAdd';
import { askYesNo } from '../../lib/questionDialog';
import React, { useState } from 'react';
import { newRecordId } from '../../lib/recordIds';
import { Party } from '../../types';
import { useApp } from '../../context/AppContext';
import { INDIAN_STATES } from '../../lib/gstCompliance';
import { validateIEC, validateGSTIN } from '../../utils/validators';
import { Modal } from '../../components/common/Modal';
import { Building2, Plus } from 'lucide-react';

interface QuickTradePartyModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultType?: 'Shipper' | 'Consignee' | 'Carrier';
  /** the country the form starts with (an import's consignee is Indian, its shipper is not) */
  defaultCountry?: string;
  onPartyCreated: (party: Party) => void;
  addParty: (party: Party) => boolean | void;
}

export const QuickTradePartyModal: React.FC<QuickTradePartyModalProps> = ({
  isOpen,
  onClose,
  defaultType = 'Shipper',
  defaultCountry,
  onPartyCreated,
  addParty,
}) => {
  const { parties, showToast } = useApp();
  const [name, setName] = useState('');
  const [type, setType] = useState<'Shipper' | 'Consignee' | 'Carrier'>(defaultType);
  const [country, setCountry] = useState(defaultCountry ?? (defaultType === 'Shipper' ? 'India' : ''));
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [gstinError, setGstinError] = useState('');
  const [iec, setIec] = useState('');
  const [vatTaxId, setVatTaxId] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const cleanGstin = gstin.trim().toUpperCase();
    if (cleanGstin) {
      const check = validateGSTIN(cleanGstin);
      if (!check.isValid) {
        setGstinError(check.message);
        showToast('error', 'Invalid GSTIN Checksum', check.message);
        return;
      }
      const dup = parties.find(p => !p.deleted_at && (p.gstin || '').trim().toUpperCase() === cleanGstin);
      if (dup) {
        const msg = `Duplicate GSTIN: already registered under ${dup.name} (${dup.code}).`;
        setGstinError(msg);
        showToast('error', 'Duplicate GSTIN', msg);
        return;
      }
    }
    setGstinError('');
    const indian = isIndianParty(country, type);
    if (type === 'Consignee' && !country.trim()) { showToast('error', 'Country needed', 'Type the country of the consignee.'); return; }
    if (indian && iec.trim() && !validateIEC(iec).isValid) { showToast('error', 'Check the IEC', validateIEC(iec).message); return; }
    const sameName = partiesNamed(parties, name);
    if (sameName.length > 0 && !(await askYesNo(sameNameQuestion(name.trim(), sameName)))) return;
    const newParty: Party = {
      id: newRecordId('party'), // Fix 11 B6
      name: name.trim(),
      code: newPartyCode(parties, name, city),
      type,
      country: country.trim(),
      city: city.trim(),
      state: indian ? (INDIAN_STATES.find(s => s.code === cleanGstin.slice(0, 2))?.name || state || undefined) : undefined,
      address: address.trim() || [city.trim(), country.trim()].filter(Boolean).join(', '),
      gstin: cleanGstin || undefined,
      iec: iec.trim() || undefined,
      vatTaxId: vatTaxId.trim() || undefined,
      primaryContactName: contactName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      // Fix 14 T3: no invented terms: 0 = the company's own default credit days, no credit limit set
      creditTermsDays: 0,
      creditLimitINR: 0,
      outstandingBalanceINR: 0,
      rating: 0,
      lastTransactionDate: '—',
      shipmentCount: 0,
    };
    if (addParty(newParty) === false) return;
    onPartyCreated(newParty);
    setName('');
    setAddress('');
    setState('');
    setGstin('');
    setIec('');
    setVatTaxId('');
    setContactName('');
    setEmail('');
    setPhone('');
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Add Trade Party (${type})`} maxWidth="lg">
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="text-[#A8A299] block mb-1">Company Legal / Trade Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Sunora Vitrified Exports Pvt Ltd"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
            />
          </div>
          <div>
            <label className="text-[#A8A299] block mb-1">Party Role *</label>
            <select
              value={type}
              onChange={e => setType(e.target.value as 'Shipper' | 'Consignee' | 'Carrier')}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
            >
              <option value="Shipper">Shipper / Exporter</option>
              <option value="Consignee">Consignee / Buyer</option>
              {defaultType === 'Carrier' && <option value="Carrier">Shipping Line (Carrier)</option>}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[#A8A299] block mb-1">City</label>
            <input
              type="text"
              value={city}
              onChange={e => setCity(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
            />
          </div>
          <div>
            <label className="text-[#A8A299] block mb-1">Country</label>
            <input
              type="text"
              value={country}
              onChange={e => setCountry(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
            />
          </div>
        </div>

        {isIndianParty(country, type) && (
          <div>
            <label htmlFor="quick-party-state" className="text-[#A8A299] block mb-1">State (decides CGST + SGST or IGST on the invoice)</label>
            <select
              id="quick-party-state"
              value={INDIAN_STATES.find(s => s.code === gstin.slice(0, 2))?.name || state}
              onChange={e => setState(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
            >
              <option value="">Choose the state</option>
              {INDIAN_STATES.filter(s => Number(s.code) < 90).map(s => <option key={s.code} value={s.name}>{s.name}</option>)}
            </select>
          </div>
        )}

        <div>
          <label className="text-[#A8A299] block mb-1">Registered Address</label>
          <input
            type="text"
            value={address}
            onChange={e => setAddress(e.target.value)}
            placeholder="Plot / Survey No, Industrial Estate, Pincode"
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="text-[#A8A299] block mb-1">GSTIN</label>
            <input
              type="text"
              value={gstin}
              onChange={e => { setGstin(e.target.value.toUpperCase()); setGstinError(''); }}
              placeholder="24AAKCK4521P1Z7"
              className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] font-mono focus:outline-none ${gstinError ? 'border-rose-500' : 'border-[#26395A] focus:border-[#E88B2A]'}`}
            />
            {gstinError && <p className="text-[10px] text-rose-400 mt-1">{gstinError}</p>}
          </div>
          <div>
            <label className="text-[#A8A299] block mb-1">IEC Code</label>
            <input
              type="text"
              value={iec}
              onChange={e => setIec(e.target.value.toUpperCase())}
              placeholder="AABCS1234A"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono focus:outline-none focus:border-[#E88B2A]"
            />
          </div>
          <div>
            <label className="text-[#A8A299] block mb-1">Overseas VAT / EORI</label>
            <input
              type="text"
              value={vatTaxId}
              onChange={e => setVatTaxId(e.target.value.toUpperCase())}
              placeholder="Overseas VAT / EORI / Tax ID, if the buyer has one"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono focus:outline-none focus:border-[#E88B2A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="text-[#A8A299] block mb-1">Primary Contact Name</label>
            <input
              type="text"
              value={contactName}
              onChange={e => setContactName(e.target.value)}
              placeholder="Rajesh Patel"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
            />
          </div>
          <div>
            <label className="text-[#A8A299] block mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="exports@company.in"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
            />
          </div>
          <div>
            <label className="text-[#A8A299] block mb-1">Phone / WhatsApp</label>
            <input
              type="text"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder="+91 98250 11223"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center gap-1.5"
          >
            <Building2 className="w-3.5 h-3.5" />
            <Plus className="w-3 h-3 -ml-1" /> Save &amp; Select Party
          </button>
        </div>
      </form>
    </Modal>
  );
};
