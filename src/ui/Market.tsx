import { act, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { ensureGeom } from '../app/geom';
import { material } from '../content/materials';
import { Segments, useSection } from './Segments';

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
  const owned = (it: (typeof G.SHOP_ITEMS)[number]) => it.kind === 'instrument' ? g.instruments.includes(it.id) : it.kind === 'tool' ? g.tools.includes(it.id) : it.kind === 'fourjaw' ? !!g.hasFourJaw : it.kind === 'vslide' ? !!g.hasVSlide : it.kind === 'kit' ? !!g.kit?.includes(it.id) : it.kind === 'mill' ? !!g.hasMill : g.hasTap;
  const items = (kinds: string[]) => G.SHOP_ITEMS.filter((it) => kinds.includes(it.kind)).sort((a, b) => Number(owned(a)) - Number(owned(b)));
  const itemRow = (it: (typeof G.SHOP_ITEMS)[number]) => {
    const own = owned(it), price = G.itemPrice(g, it.id);
    return (
      <div className="list-item" key={it.id}>
        <div className="grow">{it.label}</div>
        <span className="mono">{price} ¤</span>
        <button className="btn sm" disabled={own || g.cash < price} onClick={() => { act((d) => G.buyItem(d, it.id)); if (it.kind === 'fourjaw') void ensureGeom(); }}>{own ? 'Owned' : 'Buy'}</button>
      </div>
    );
  };
  return (
    <div className="stack">
      <h1>Market</h1>
      {g.listings.length > 0 && <div className="panel">
        <header><h2>Classifieds &amp; auctions</h2></header>
        <div className="body">
          {g.listings.map((l) => (
            <div className="card" key={l.id}>
              <div className="row"><div className="title grow">{l.title}</div><b className="mono">{l.price} ¤</b></div>
              <p className="small">{l.condition}</p>
              <button className="btn primary" disabled={g.cash < l.price} onClick={() => {
                const e = act((d) => G.buyListing(d, l.id));
                if (!e) toast('Bought. It’s in the shop.', 'good');
              }}>{g.cash < l.price ? `Need ${l.price - Math.floor(g.cash)} ¤ more` : 'Buy and collect (2 h)'}</button>
            </div>
          ))}
        </div>
      </div>}
      <Segments label="Market" value={sec} onChange={setSec} items={[
        { id: 'stock', label: 'Stock' }, { id: 'tools', label: 'Instruments' }, { id: 'kit', label: 'Machines' }, { id: 'rack', label: 'Rack', count: g.stock.length },
      ]} />
      {sec === 'stock' && <div className="panel">
        <header><h2>Metal supplier</h2><span className="grow" /><span className="small muted">cut to length</span></header>
        <div className="body stack">
          <div className="row tight">
            {([['round', 'Round bar'], ['flat', 'Square & flat'], ['blank', 'Big blanks']] as const).map(([k, l]) => <button key={k} className={`btn sm ${kind === k ? 'primary' : ''}`} onClick={() => setKind(k)}>{l}</button>)}
          </div>
          {G.STOCK_CATALOG.map((c, i) => {
            if (stockKind(c) !== kind) return null;
            const p = G.stockPrice(g, i);
            return (
              <div className="list-item" key={i}>
                <div className="grow">{material(c.materialId).name}<div className="small muted mono">{sizeText(c)}</div></div>
                <span className="mono">{priceText(p)} ¤</span>
                <button className="btn sm" disabled={g.cash < p} onClick={() => act((d) => G.buyStock(d, i))}>Buy</button>
              </div>
            );
          })}
        </div>
      </div>}
      {sec === 'tools' && <div className="panel"><header><h2>Instruments &amp; tools</h2></header><div className="body">{items(['instrument', 'tool']).map(itemRow)}</div></div>}
      {sec === 'kit' && <div className="panel"><header><h2>Machines &amp; kit</h2></header><div className="body">{items(['fourjaw', 'tap', 'vslide', 'kit', 'mill']).map(itemRow)}</div></div>}
      {sec === 'rack' && <div className="panel">
        <header><h2>Your rack</h2></header>
        <div className="body">
          {g.stock.length === 0 && <p className="small muted">Nothing on the rack. Buy bar under Stock.</p>}
          {g.stock.map((st) => (
            <div className="list-item" key={st.id}><div className="grow">{st.label}</div><span className="mono small">{st.shape === 'flat' && !st.thick ? `${st.length.toFixed(0)} mm left` : ''}</span></div>
          ))}
        </div>
      </div>}
    </div>
  );
}
