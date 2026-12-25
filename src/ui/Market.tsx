import { useEffect, useState } from 'react';
import { act, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { ensureGeom } from '../app/geom';
import { material } from '../content/materials';
import { Segments, useSection } from './Segments';
import { canSlate, itemWorth, ownsItem, paySlate, sellItem, sellStock, stockWorth, whyNotSell } from '../game/money';

const INCH: Record<string, string> = { '12.7': '½', '15.875': '⅝', '25.4': '1' };
const mmText = (v: number) => (Number.isInteger(v) ? `${v}` : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));
/** Bar as a supplier would list it: inch sizes by their name, the rest in millimetres. */
function sizeText(c: (typeof G.STOCK_CATALOG)[number]) {
  const shape = (c as { shape?: 'square' | 'flat' }).shape ?? 'round';
  if (shape === 'flat') return `flat 1 × ¼ in, ${c.length} long`;
  if (shape === 'square') return `□1 in, ${c.length} long (sawn block)`;
  const inch = INCH[String(c.dia)];
  return `Ø${inch ? `${inch} in` : `${mmText(c.dia)} mm`}, ${c.length} long`;
}
const priceText = (p: number) => (p >= 10 ? `${Math.round(p)}` : `${+p.toFixed(1)}`);
type StockKind = 'round' | 'flat' | 'blank';
const stockKind = (c: (typeof G.STOCK_CATALOG)[number]): StockKind => {
  const shape = (c as { shape?: string }).shape ?? 'round';
  return shape !== 'round' ? 'flat' : c.dia > 26 ? 'blank' : 'round';
};

export function Market() {
  const g = useGame();
  const [sec, setSec] = useSection<'stock' | 'tools' | 'kit' | 'rack'>('market', 'stock');
  const [kind, setKind] = useSection<StockKind>('market-stock', 'round');
  const owned = (it: (typeof G.SHOP_ITEMS)[number]) => ownsItem(g, it);
  // selling takes two taps: the second one says what it'll fetch
  const [selling, setSelling] = useState<string | null>(null);
  useEffect(() => { if (!selling) return; const t = setTimeout(() => setSelling(null), 4000); return () => clearTimeout(t); }, [selling]);
  const sell = (id: string, worth: number, go: () => void) => (
    <button className={`btn sm ${selling === id ? 'danger' : ''}`} onClick={() => { if (selling !== id) { setSelling(id); return; } setSelling(null); go(); }}>{selling === id ? `Sell for ${priceText(worth)} ¤?` : 'Sell'}</button>
  );
  const items = (kinds: string[]) => G.SHOP_ITEMS.filter((it) => kinds.includes(it.kind)).sort((a, b) => Number(owned(a)) - Number(owned(b)));
  const itemRow = (it: (typeof G.SHOP_ITEMS)[number]) => {
    const own = owned(it), price = G.itemPrice(g, it.id), no = own ? whyNotSell(g, it.id) : null, short = price - g.cash;
    return (
      <div className={`list-item ${own ? 'owned' : ''}`} key={it.id}>
        <div className="grow">{it.label}{own && <span className="small good"> · owned</span>}{it.kind === 'blank' && <span className="small muted"> · {g.blanks ?? 0} in the drawer</span>}{own && no && <div className="small muted">{no}</div>}{!own && short > 0 && <div className="small muted">{Math.ceil(short)} ¤ short</div>}</div>
        {!own && <span className="mono">{price} ¤</span>}
        {own ? (no || g.free ? null : sell(it.id, itemWorth(g, it.id), () => { if (!act((d) => sellItem(d, it.id))) toast('Sold.', 'good'); }))
          : <button className="btn sm" disabled={g.cash < price} onClick={() => { act((d) => G.buyItem(d, it.id)); if (it.kind === 'fourjaw') void ensureGeom(); }}>Buy</button>}
      </div>
    );
  };
  return (
    <div className="stack">
      <h1>Market</h1>
      {g.owed > 0 && <div className="note-line row">
        <span className="grow small"><b>{priceText(g.owed)} ¤ on the slate.</b> Half of each payment goes to it until it’s cleared.</span>
        <button className="btn sm" disabled={g.cash <= 0} onClick={() => act((d) => paySlate(d))}>{g.cash >= g.owed ? 'Pay it off' : `Pay ${Math.max(0, Math.floor(g.cash))} ¤ now`}</button>
      </div>}
      {g.listings.length > 0 && <div className="panel">
        <header><h2>Classifieds &amp; auctions</h2></header>
        <div className="body">
          <div className="cards">{g.listings.map((l) => (
            <div className="card" key={l.id}>
              <div className="row"><div className="title grow">{l.title}</div><b className="mono">{l.price} ¤</b></div>
              <p className="small">{l.condition}</p>
              <button className="btn primary" disabled={g.cash < l.price} onClick={() => {
                const e = act((d) => G.buyListing(d, l.id));
                if (!e) toast('Bought. It’s in the shop.', 'good');
              }}>{g.cash < l.price ? `Need ${l.price - Math.floor(g.cash)} ¤ more` : 'Buy and collect (2 h)'}</button>
            </div>
          ))}</div>
        </div>
      </div>}
      <Segments label="Market" value={sec} onChange={setSec} items={[
        { id: 'stock', label: 'Stock' }, { id: 'tools', label: 'Instruments' }, { id: 'kit', label: 'Machines' }, { id: 'rack', label: 'Rack', count: g.stock.length },
      ]} />
      {sec === 'stock' && <div className="panel">
        <header><h2>Metal supplier</h2><span className="grow" /><span className="small muted">sold in the lengths shown</span></header>
        <div className="body stack">
          <div className="row tight">
            {([['round', 'Round bar'], ['flat', 'Square & flat'], ['blank', 'Big blanks']] as const).map(([k, l]) => <button key={k} className={`btn sm ${kind === k ? 'primary' : ''}`} onClick={() => setKind(k)}>{l}</button>)}
          </div>
          <div className="cols">{G.STOCK_CATALOG.map((c, i) => {
            if (stockKind(c) !== kind) return null;
            const p = G.stockPrice(g, i);
            return (
              <div className="list-item" key={i}>
                <div className="grow">{material(c.materialId).name}<div className="small muted mono">{sizeText(c)}</div></div>
                <span className="mono">{priceText(p)} ¤</span>
                {canSlate(g, i)
                  ? <button className="btn sm" title="The merchant will let you owe for it" onClick={() => act((d) => G.buyStock(d, i))}>On the slate</button>
                  : <button className="btn sm" disabled={g.cash < p} onClick={() => act((d) => G.buyStock(d, i))}>Buy</button>}
              </div>
            );
          })}</div>
        </div>
      </div>}
      {sec === 'tools' && <div className="panel"><header><h2>Instruments &amp; tools</h2></header><div className="body"><div className="cols">{items(['blank', 'instrument', 'tool']).map(itemRow)}</div></div></div>}
      {sec === 'kit' && <div className="panel"><header><h2>Machines &amp; kit</h2></header><div className="body"><div className="cols">{items(['fourjaw', 'tap', 'vslide', 'kit', 'mill']).map(itemRow)}</div></div></div>}
      {sec === 'rack' && <div className="panel">
        <header><h2>Your rack</h2></header>
        <div className="body">
          {g.stock.length === 0 && <p className="small muted">Nothing on the rack. Buy bar under Stock.</p>}
          <div className="cols">{g.stock.map((st) => (
            <div className="list-item" key={st.id}><div className="grow">{st.label}{st.wp && <span className="small muted"> · part used</span>}</div><span className="mono small">{st.shape === 'flat' && !st.thick ? `${st.length.toFixed(0)} mm left` : ''}</span>
              {!g.free && sell(st.id, stockWorth(g, st), () => act((d) => sellStock(d, st.id)))}</div>
          ))}</div>
        </div>
      </div>}
    </div>
  );
}
