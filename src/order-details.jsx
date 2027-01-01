import React, {useEffect, useState} from 'react';
import {MapPin, Navigation} from 'lucide-react';
import {api, Form} from './main';
import {customerInfo,orderReference} from './customer-info';
import {euro} from './finance';
import {winorderPlaceId} from '../shared/winorder-fields';

const text = value => ['string','number','boolean'].includes(typeof value) ? String(value) : '';
const list = value => !value ? [] : Array.isArray(value) ? value : [value];
const labels = {
  OrderID:'Bestellnummer', ProviderReference:'Bestellreferenz', Customer:'Kunde', CustomerNo:'Kundennummer', DeliveryAddress:'Lieferadresse', BillAddress:'Rechnungsadresse',
  Title:'Anrede', FirstName:'Vorname', LastName:'Nachname', Company:'Firma', Street:'Straße', HouseNo:'Hausnummer',
  AddAddress:'Adresszusatz', Zip:'Postleitzahl', City:'Ort', State:'Bundesland', Country:'Land', PhoneNo:'Telefon', Mobile:'Mobiltelefon', EMail:'E-Mail', Email:'E-Mail',
  DescriptionOfWay:'Anfahrt / Wegbeschreibung', StoreData:'Filiale', StoreId:'Filialnummer', StoreID:'Filialnummer', StoreName:'Filialname',
  AddInfo:'Bestellung und Zahlung', DeliverType:'Lieferart', DeliveryType:'Lieferart', DateTimeOrder:'Vorbestellung / gewünschte Zeit', PromisedETA:'Zugesagte Lieferzeit',
  DiscountValue:'Rabattbetrag', DiscountPercent:'Rabatt (%)', DiscountName:'Rabatt', DeliverLumpSum:'Liefergebühr', CurrencyStr:'Währung',
  PaymentType:'Zahlungsart', PaymentFee:'Zahlungsgebühr', MinQuantitySurcharge:'Mindermengenzuschlag', MinOrderValue:'Mindestbestellwert',
  Tip:'Trinkgeld', Total:'Gesamtbetrag', TransactionID:'Zahlungsreferenz', ContactlessDelivery:'Kontaktlose Lieferung', Comment:'Hinweis',
  ArticleList:'Bestellte Artikel', Article:'Artikel', ArticleNo:'Artikelnummer', ArticleName:'Artikelname', ArticleSize:'Größe', Count:'Anzahl',
  Price:'Preis laut Kasse', Tax:'Steuer', Deposit:'Pfand', SubArticleList:'Zusätze', SubArticle:'Zusatz', Partition:'Aufteilung',
};

export function NavigationLinks({order}) {
  if (!order.address?.trim() || order.noAddress) return null;
  const destination=[order.address.trim(),[order.postalCode,order.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const placeId=winorderPlaceId(order.address);
  const google='https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(placeId ? 'Lieferadresse' : destination)+(placeId ? '&destination_place_id='+encodeURIComponent(placeId) : '');
  return <>
    <a className="secondary" aria-label="Google Maps öffnen" href={google} target="_blank" rel="noreferrer"><MapPin size={17} />Google Maps</a>
    {!placeId && <a className="secondary" aria-label="Waze öffnen" href={'https://waze.com/ul?q='+encodeURIComponent(destination)+'&navigate=yes&utm_source=jeffreyys-management'} target="_blank" rel="noreferrer"><Navigation size={17} />Waze</a>}
  </>;
}

function SourceFields({value,depth=0}) {
  if (!value || typeof value!=='object') return <span>{text(value) || '—'}</span>;
  if (depth>12) return <pre className="order-notes">{JSON.stringify(value,null,2)}</pre>;
  return <dl className="order-source-fields">{Object.entries(value).map(([key,entry]) => <div key={key}>
    <dt>{Array.isArray(value) ? Number(key)+1 : Object.hasOwn(labels,key) ? labels[key] : key}</dt>
    <dd>{entry && typeof entry==='object' ? <SourceFields value={entry} depth={depth+1} /> : text(entry) || '—'}</dd>
  </div>)}</dl>;
}

function Article({article,extra=false}) {
  if (!article || typeof article!=='object') return null;
  const quantity=text(article.Count), price=text(article.Price), size=text(article.ArticleSize);
  return <li>
    <strong>{quantity ? quantity+' × ' : ''}{text(article.ArticleName) || (extra ? 'Zusatz' : 'Artikel')}{size ? ' · '+size : ''}</strong>
    {price && <span className="order-item-price">Preis laut Kasse: {price}</span>}
    {text(article.ArticleNo) && <small>Art.-Nr. {text(article.ArticleNo)}</small>}
    {text(article.Partition) && <small>Aufteilung: {text(article.Partition)}</small>}
    {text(article.Comment) && <p className="order-notes">{text(article.Comment)}</p>}
    {list(article.SubArticleList?.SubArticle).length>0 && <ul>{list(article.SubArticleList.SubArticle).map((item,index)=><Article key={index} article={item} extra />)}</ul>}
  </li>;
}

export function CustomerContact({order,info,showNotes=true}) {
  const {displayName,company,phone,mobile,email,notes,providerReference}=info || customerInfo(order);
  return <div className="order-customer">
    <p><strong>{displayName || company || 'Name nicht übermittelt'}</strong></p>
    {providerReference && <p>Portal-Bestellnummer: <strong>{providerReference}</strong></p>}
    {company && displayName && <p className="customer-company">{company}</p>}
    {(phone || mobile || email) && <div className="order-contact-actions">
      {phone && <a className="secondary" href={'tel:'+phone} aria-label={'Anrufen: '+phone}>{phone}</a>}
      {mobile && <a className="secondary" href={'tel:'+mobile} aria-label={'Mobil: '+mobile}>{mobile}</a>}
      {email && <a className="customer-email" href={'mailto:'+email}>{email}</a>}
    </div>}
    {showNotes && notes && <p className="order-notes delivery-notes">{notes}</p>}
  </div>;
}

export function OrderDetails({order,act,canCorrect=false,role='chef',showPayment=true}) {
  const [showAll,setShowAll]=useState(false);
  const [error,setError]=useState('');
  const [loaded,setLoaded]=useState(order);
  useEffect(()=>{setLoaded(order);},[order]);
  useEffect(()=>{
    if (order.source!=='winorder' || order.winorderDetails || !order.hasDetails || !order.id) return;
    let alive=true;
    api('orders/'+encodeURIComponent(order.id)).then(full=>{if(alive)setLoaded(full);}).catch(()=>{});
    return ()=>{alive=false;};
  },[order.id, order.hasDetails, order.winorderDetails, order.source]);
  if (order.source!=='winorder') return null;
  order = loaded || order;
  const details=order.winorderDetails;
  const articles=list(details?.ArticleList?.Article);
  return <div className="imported-order-details">
    <CustomerContact order={order} />
    {role==='chef' && showPayment && <p>{order.amount==null ? 'Betrag fehlt' : euro(order.amount)} · {order.payment==='cash' ? 'Bar kassieren' : order.payment==='online' ? 'Bereits bezahlt' : 'Zahlungsart fehlt'}{order.paymentLabel && <> · {order.paymentLabel}</>}</p>}
    {order.reviewIssues?.length>0 && <div className="notice">{order.reviewIssues.join(' · ')}</div>}
    {canCorrect && act && (order.reviewIssues?.length>0 || winorderPlaceId(order.address) || !order.address?.trim() || !order.city?.trim()) && (()=>{
      const addressMissing=!!(order.reviewIssues?.includes('Lieferadresse ergänzen') || winorderPlaceId(order.address) || !order.address?.trim() || !order.city?.trim());
      return <details open={role==='driver'}><summary>{role==='driver' ? (addressMissing ? 'Adresse eintragen' : 'Angaben ergänzen') : 'Angaben ergänzen'}</summary>
      <Form initial={{...order,address:winorderPlaceId(order.address)?'':(order.address || ''),amount:order.amount ?? '',payment:order.payment || '',tipOnline:order.tipOnline || 0,tipCash:order.tipCash || 0}}
        fields={[{name:'address',label:'Straße & Hausnummer',required:false},{name:'postalCode',label:'PLZ',pattern:'[0-9]{5}'},{name:'city',label:'Ort',required:false},
          {name:'amount',label:'Bestellbetrag ohne Trinkgeld (€)',type:'number',min:0,step:0.01},
          ...(role==='chef' ? [{name:'tipOnline',label:'Online-Trinkgeld (€)',type:'number',min:0,step:0.01},
          {name:'tipCash',label:'Bar-Trinkgeld (€)',type:'number',min:0,step:0.01}] : []),
          {name:'payment',label:'Zahlungsart',options:[{value:'',label:'Bitte wählen'},{value:'cash',label:'Bar kassieren'},{value:'online',label:'Bereits bezahlt'}]}]}
        submit={role==='driver' && addressMissing ? 'Adresse speichern' : 'Angaben speichern'} onSubmit={async values=>{setError('');try{await act('reviewImportedOrder',{id:order.id,...values,amount:Number(values.amount),...(role==='chef'?{tipOnline:Number(values.tipOnline),tipCash:Number(values.tipCash)}:{})});}catch(e){setError(e.message);}}} />
      {error && <p role="alert">{error}</p>}
    </details>;
    })()}
    {order.kitchenReady && <p className="notice">Abholbereit</p>}
    {role!=='driver' && <details className="order-articles" open={role==='kitchen' ? true : undefined}><summary>Bestellte Artikel</summary>
    {articles.length>0 ? <ul className="order-article-list">{articles.map((article,index)=><Article key={index} article={article} />)}</ul>
      : order.articleDescription ? <p className="order-notes">{order.articleDescription}</p> : <p>Keine Artikelangaben übertragen.</p>}
    </details>}
    {role==='chef' && details && <details className="order-all-details" onToggle={event=>setShowAll(event.currentTarget.open)}><summary>Alle Bestellangaben</summary>{showAll && <SourceFields value={details} />}</details>}
  </div>;
}

export function DeliveryBoard({data,user,act}) {
  if (user.role!=='chef') return null;
  const orders=(data.deliveryBoard || []).slice().sort((a,b)=>(b.claimedAt || b.createdAt).localeCompare(a.claimedAt || a.createdAt));
  return <section className="delivery-board" aria-label="Lieferübersicht"><h2>Wer liefert welche Bestellung?</h2>
    {!orders.length ? <p>Noch keine Lieferungen übernommen.</p> : <div className="delivery-grid">{orders.map(order=><article className="delivery-board-card" key={order.id}>
      <h3>{order.driverName || (order.driverRemoved ? 'Gelöschter Mitarbeiter' : 'Nicht zugeordnet')}</h3>
      <p><strong>{order.status==='delivered' ? 'Zugestellt' : 'Unterwegs / übernommen'}</strong>{order.claimedAt ? ' · '+new Date(order.claimedAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'}) : ''}</p>
      <p>{order.address} · {order.postalCode} {order.city}</p>
      <p className="order-reference" title={order.orderNumber}>Bestellung {orderReference(order)}</p>
      <details><summary>Bestelldetails</summary><OrderDetails order={order} act={act} canCorrect={order.status==='open' && (user.role==='chef' || user.id===order.employeeId)} /><div className="order-contact-actions"><NavigationLinks order={order} /></div></details>
    </article>)}</div>}
  </section>;
}
