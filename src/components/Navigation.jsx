import { Icon } from './Icon';
import { PAGES } from '../services/mockDataService';

export function Navigation({ page, onNavigate, onOpenAddTx, onToggleMini, onCloseMobile }) {
  const navBtn = (i, label) => (
    <button
      key={i}
      type="button"
      className={page === i ? 'on' : ''}
      onClick={() => onNavigate(i)}
      title={PAGES[i][0]}
    >
      <Icon name={PAGES[i][1]} />
      <span>{label || PAGES[i][0]}</span>
    </button>
  );

  return (
    <>
      <div className="shade" onClick={onCloseMobile} />
      <aside id="side" aria-label="Navigasi utama">
        <div className="top">
          <button
            type="button"
            className="col"
            aria-label="Ciutkan atau lebarkan sidebar"
            title="Ciutkan atau lebarkan sidebar"
            onClick={onToggleMini}
          >
            <Icon name="panel-left" />
          </button>
          <div className="brand">
            Co-Pilot UMKM
            <small>Kedai Rasa Nusantara</small>
          </div>
        </div>
        <div className="g">Area utama</div>
        {[0, 1, 2, 3, 4].map((i) => navBtn(i))}
        <div className="g">Area AI</div>
        {navBtn(5)}
        {navBtn(6)}
        <div className="g">Pengaturan</div>
        {navBtn(7)}
        {navBtn(8)}
        <button type="button" style={{ marginTop: 'auto' }} onClick={() => onNavigate(7)}>
          <Icon name="circle-user" />
          <span>
            Sari Wulandari
            <br />
            Pemilik
          </span>
        </button>
      </aside>
      <nav className="bot" id="bot">
        {navBtn(0)}
        {navBtn(1, 'Transaksi')}
        <button type="button" onClick={onOpenAddTx}>
          <Icon name="plus-circle" />
          <span>Catat</span>
        </button>
        {navBtn(5, 'AI')}
        {navBtn(6, 'Insight')}
      </nav>
    </>
  );
}
