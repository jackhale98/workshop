import { act, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { ensureGeom } from '../app/geom';
import { material } from '../content/materials';

export function Market() {
  const g = useGame();
  return (
    <div className="stack">
      <h1>Market</h1>
      <div className="panel">
        <header><h2>Classifieds &amp; auctions</h2></header>
        <div className="body">
          {g.listings.length === 0 && <p className="muted">Nothing interesting this week.</p>}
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
      </div>

      <div className="panel">
        <header><h2>Stock — metal supplier</h2><span className="grow" /><span className="small muted">real price ratios, game pacing</span></header>
        <div className="body">
          <table className="paper">
            <thead><tr><th>Bar</th><th>Size</th><th>Price</th><th></th></tr></thead>
            <tbody>
              {G.STOCK_CATALOG.map((c, i) => {
                const shape = (c as { shape?: 'square' | 'flat' }).shape ?? 'round';
                const p = G.stockPrice(g, i);
                return (
                  <tr key={i}>
                    <td>{material(c.materialId).name}</td>
                    <td className="mono">{shape === 'flat' ? 'flat 1 × ¼' : `${shape === 'square' ? '□' : 'Ø'}${(c.dia / 25.4).toFixed(c.dia === 25.4 ? 0 : 1)}`} in × {c.length}{shape === 'square' ? ' block' : shape === 'flat' ? ' bar' : ''}</td>
                    <td className="num">{p.toFixed(1)} ¤</td>
                    <td><button className="btn sm" disabled={g.cash < p} onClick={() => act((d) => G.buyStock(d, i))}>Buy</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <header><h2>Tools &amp; instruments</h2></header>
        <div className="body">
          {G.SHOP_ITEMS.map((it) => {
            const owned = it.kind === 'instrument' ? g.instruments.includes(it.id) : it.kind === 'tool' ? g.tools.includes(it.id) : it.kind === 'fourjaw' ? !!g.hasFourJaw : it.kind === 'vslide' ? !!g.hasVSlide : it.kind === 'kit' ? !!g.kit?.includes(it.id) : it.kind === 'mill' ? !!g.hasMill : g.hasTap;
            return (
              <div className="list-item" key={it.id}>
                <div className="grow">{it.label}</div>
                <span className="mono">{G.itemPrice(g, it.id)} ¤</span>
                <button className="btn sm" disabled={owned || g.cash < G.itemPrice(g, it.id)} onClick={() => { act((d) => G.buyItem(d, it.id)); if (it.kind === 'fourjaw') void ensureGeom(); }}>{owned ? 'Owned' : 'Buy'}</button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel">
        <header><h2>Your stock</h2></header>
        <div className="body">
          {g.stock.map((s) => (
            <div className="list-item" key={s.id}><div className="grow">{s.label}</div><span className="mono small">{s.shape === 'flat' && !s.thick ? `${s.length.toFixed(0)} mm left` : ''}</span></div>
          ))}
        </div>
      </div>
    </div>
  );
}
