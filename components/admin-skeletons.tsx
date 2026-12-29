// Loading states for the workspace and the platform owner's pages (loading.tsx files, and the outline shown
// the moment a menu link is clicked). Each one follows its page's own layout: the real title, tabs and
// column names, with placeholders only where data goes. The layout classes are in app/admin/skeletons.css
// and the globally loaded styles, never a page's stylesheet: that hasn't loaded yet when a link is clicked.
// When a page's layout changes, change its outline here.

/** One placeholder shape. Width and height are CSS lengths. */
export function Bone({ w = "100%", h = 12, r, className = "" }: { w?: string | number; h?: string | number; r?: number; className?: string }) {
  return <span className={`sk ${className}`} style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />;
}

const times = (count: number) => Array.from({ length: count }, (_, index) => index);

function Busy({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
  return <div className={`sk-page ${className}`} aria-busy="true" aria-live="polite"><span className="sr-only">{label}</span>{children}</div>;
}

export function SkHeading({ eyebrow, title, text, actions = 0 }: { eyebrow?: string; title: string; text?: string; actions?: number }) {
  return <div className="admin-page-heading">
    <div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{text && <p>{text}</p>}</div>
    {actions > 0 && <div className="admin-heading-actions">{times(actions).map((index) => <Bone key={index} w={index ? 130 : 150} h={42} r={12} />)}</div>}
  </div>;
}

/** An underlined tab row with the real tab names. */
function Tabs({ names }: { names: string[] }) {
  return <div className="sk-tabbar">{names.map((name, index) => <span key={name} className={index ? undefined : "is-active"}>{name}</span>)}</div>;
}

function Panel({ title, meta, className = "", children }: { title?: string; meta?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return <section className={`workspace-panel sk-panel ${className}`}>
    {title && <div className="panel-heading"><h2>{title}</h2>{meta ?? <Bone w={80} h={12} />}</div>}
    {children}
  </section>;
}

function Stats({ labels, note = true }: { labels: string[]; note?: boolean }) {
  return <div className="sk-stats" style={{ "--sk-cols": labels.length } as React.CSSProperties}>{labels.map((label) => <div key={label}>
    <span>{label}</span><Bone w={72} h={24} />{note && <Bone w="70%" h={10} />}
  </div>)}</div>;
}

type Cell = "name" | "item" | "text" | "short" | "pill" | "button" | "buttons" | "none";

/** A table with the page's real column names. */
function Table({ columns, rows = 4 }: { columns: [string, Cell][]; rows?: number }) {
  return <div className="sk-table-scroll"><table className="sk-data">
    <thead><tr>{columns.map(([name], index) => <th key={index}>{name}</th>)}</tr></thead>
    <tbody>{times(rows).map((row) => <tr key={row}>{columns.map(([, cell], index) => <td key={index}>
      {cell === "name" && <><Bone w={150 - (row % 3) * 22} h={13} /><Bone w={104 - (row % 2) * 18} h={10} className="sk-gap" /></>}
      {cell === "item" && <div className="sk-item"><Bone w={40} h={40} r={8} /><div><Bone w={130 - (row % 3) * 18} h={13} /><Bone w={80} h={10} className="sk-gap" /></div></div>}
      {cell === "text" && <Bone w={96 - (row % 3) * 12} h={12} />}
      {cell === "short" && <Bone w={48} h={12} />}
      {cell === "pill" && <Bone w={78} h={24} r={99} />}
      {cell === "button" && <Bone w={82} h={32} r={9} />}
      {cell === "buttons" && <div className="sk-item"><Bone w={66} h={32} r={9} /><Bone w={66} h={32} r={9} /></div>}
    </td>)}</tr>)}</tbody>
  </table></div>;
}

/** A form: labelled inputs two to a row. `wide` fields take the full row. */
function Fields({ labels, wide = [] }: { labels: string[]; wide?: string[] }) {
  return <div className="sk-fields">{labels.map((label) => <div key={label} className={wide.includes(label) ? "is-wide" : undefined}>
    <span>{label}</span><Bone h={42} r={10} />
  </div>)}</div>;
}

function CreateForm({ title, labels, wide, button = 150 }: { title: string; labels: string[]; wide?: string[]; button?: number }) {
  return <section className="workspace-panel sk-panel sk-pad">
    <h2 className="sk-title">{title}</h2>
    <Fields labels={labels} wide={wide} />
    <Bone w={button} h={42} r={11} className="sk-gap-lg" />
  </section>;
}

/** Rows of a list: an optional picture, two lines of text and controls on the right. */
function List({ rows = 3, thumb = 40, actions = [86] }: { rows?: number; thumb?: number; actions?: number[] }) {
  return <>{times(rows).map((row) => <div className="sk-line-row" key={row}>
    {thumb > 0 && <Bone w={thumb} h={thumb} r={11} />}
    <div className="sk-grow"><Bone w={`${38 - (row % 3) * 6}%`} h={13} /><Bone w={`${58 - (row % 2) * 12}%`} h={10} className="sk-gap" /></div>
    {actions.map((width, index) => <Bone key={index} w={width} h={32} r={9} />)}
  </div>)}</>;
}

function Lines({ widths }: { widths: string[] }) {
  return <>{widths.map((width, index) => <Bone key={index} w={width} h={12} className="sk-gap-lg" />)}</>;
}

// ---------------------------------------------------------------------------------------------- Home

export function SkDashboard() {
  return <Busy label="Loading your overview" className="sk-ws">
    <header className="sk-ws-title"><h1>Overview</h1><Bone w={150} h={44} r={10} className="sk-push" /><Bone w={160} h={44} r={10} /></header>
    <section className="sk-box">
      <div className="sk-between"><h2>Sales overview</h2><Bone w={140} h={44} r={10} /></div>
      <div className="sk-metrics">{["Gross sales", "Orders", "Avg. order value"].map((label) => <div key={label}><span>{label}</span><Bone w={110} h={28} /></div>)}</div>
      <Bone h={40} r={10} />
    </section>
    <div className="sk-columns">
      <section className="sk-box sk-tall">
        <div className="sk-between"><h2>Recent orders</h2><Bone w={110} h={12} /></div>
        {times(5).map((row) => <div className="sk-order" key={row}>
          <Bone w={42} h={46} r={7} />
          <div className="sk-grow"><Bone w={`${62 - (row % 3) * 10}%`} h={13} /><Bone w={72} h={20} r={99} className="sk-gap" /></div>
          <div className="sk-end"><Bone w={56} h={13} /><Bone w={40} h={10} className="sk-gap" /></div>
        </div>)}
      </section>
      <section className="sk-box"><h2>Store status</h2><Lines widths={["100%", "100%", "55%"]} /></section>
      <section className="sk-box"><h2>Quick actions</h2>{times(3).map((index) => <Bone key={index} h={44} r={10} className="sk-gap-lg" />)}</section>
    </div>
  </Busy>;
}

export function SkApps() {
  return <Busy label="Loading apps">
    <SkHeading eyebrow="ADD WHAT YOUR STORE NEEDS" title="Apps" text="Install extra features for your store. Each one adds its own page or storefront piece, and you can remove it any time." />
    <Bone w={190} h={13} className="sk-after" />
    <div className="apps-grid">{times(6).map((index) => <article className="app-card" key={index}>
      <div className="sk-item"><Bone w={44} h={44} r={12} /><div><Bone w={120} h={15} /><Bone w={76} h={10} className="sk-gap" /></div></div>
      <Lines widths={["96%", "72%", "58%", "64%"]} />
      <Bone w={110} h={34} r={9} className="sk-gap-lg" />
    </article>)}</div>
  </Busy>;
}

// ---------------------------------------------------------------------------------------------- Build

export function SkStorefronts() {
  return <Busy label="Loading your storefronts">
    <SkHeading eyebrow="YOUR BRANDS, YOUR WAY" title="Your storefronts" text="Each brand has its own catalog, collections, look and address." actions={1} />
    <StoreCards />
  </Busy>;
}

/** Cards shaped like a store: picture, status, name, what's in it and its buttons. */
function StoreCards() {
  return <div className="sk-stores">{times(3).map((index) => <div className="sk-store" key={index}>
    <Bone h={220} r={0} />
    <div><Bone w={120} h={24} r={99} /><Bone w="72%" h={20} /><Bone w="54%" h={12} /><Bone h={42} r={11} /><Bone h={42} r={11} /></div>
  </div>)}</div>;
}

export function SkStores() {
  return <Busy label="Loading your stores">
    <SkHeading eyebrow="ONE PRODUCT, ONE SITE" title="Single-product stores" text="Each product has its own site, look and address." actions={1} />
    <StoreCards />
  </Busy>;
}

export function SkTemplates() {
  return <Busy label="Loading templates">
    <SkHeading eyebrow="DESIGNS FOR EVERY STORE" title="Templates" text="Ready-made looks for your storefronts and single-product pages. Each one is a starting point: change colours, fonts and blocks as much as you like." />
    <Tabs names={["Complete themes", "Storefront designs", "Single-product themes"]} />
    <div className="sk-cards">{times(6).map((index) => <div className="sk-card-tile" key={index}>
      <Bone h={190} r={0} /><div><Bone w="55%" h={17} /><Bone w="92%" h={11} className="sk-gap-lg" /><Bone w="70%" h={11} className="sk-gap" /><Bone w={130} h={38} r={10} className="sk-gap-lg" /></div>
    </div>)}</div>
  </Busy>;
}

export function SkResearch() {
  return <Busy label="Loading research">
    <SkHeading eyebrow="FIND THE NEXT WINNER" title="Product research" text="Spot what’s selling and what people search for, check the numbers, then add it to your storefront." />
    <Panel title="Find products" className="sk-pad-body">
      <div className="sk-row">{[120, 130, 110].map((width, index) => <Bone key={index} w={width} h={38} r={10} />)}</div>
      <div className="sk-row sk-gap-lg"><Bone h={46} r={11} className="sk-grow" /><Bone w={120} h={46} r={11} /></div>
      <div className="sk-row sk-gap-lg">{times(4).map((index) => <Bone key={index} w={140} h={36} r={9} />)}</div>
    </Panel>
    <h2 className="sk-title">Saved ideas</h2>
    <div className="sk-row sk-after">{times(5).map((index) => <Bone key={index} w={100} h={36} r={99} />)}</div>
    <div className="sk-cards">{times(3).map((index) => <div className="sk-card-tile" key={index}><div><Bone w="70%" h={15} /><Bone w="45%" h={11} className="sk-gap" /><div className="sk-row sk-gap-lg"><Bone w={70} h={22} r={99} /><Bone w={56} h={22} r={99} /></div></div></div>)}</div>
  </Busy>;
}

export function SkCatalog() {
  return <Busy label="Loading products" className="sk-ws">
    <header className="sk-ws-title"><h1>Products</h1><Bone w={110} h={13} /><Bone w={150} h={44} r={12} className="sk-push" /></header>
    <section className="sk-box sk-flush">
      <Tabs names={["All", "Digital", "Physical", "Print on demand"]} />
      <div className="sk-tools"><Bone h={44} r={10} className="sk-grow" />{times(3).map((index) => <Bone key={index} w={130} h={44} r={10} />)}</div>
      <Table columns={[["Product", "item"], ["Type", "text"], ["Store", "text"], ["Status", "pill"], ["Price", "text"], ["", "buttons"]]} rows={6} />
      <div className="sk-pages"><Bone w={150} h={12} /><Bone w={140} h={32} r={9} /></div>
    </section>
  </Busy>;
}

/** The editors for a new or existing product. */
export function SkEditor() {
  return <Busy label="Loading the editor">
    <Bone w={160} h={14} className="sk-back" />
    <div className="admin-page-heading"><div><Bone w={160} h={11} /><Bone w={260} h={36} className="sk-gap-lg" /><Bone w={210} h={12} className="sk-gap" /></div></div>
    <div className="product-editor">
      <div className="editor-main">
        <Panel className="sk-pad"><h2 className="sk-title">The essentials</h2><Fields labels={["Name", "Tagline", "Price", "Description"]} wide={["Name", "Tagline", "Description"]} /></Panel>
        <Panel className="sk-pad"><h2 className="sk-title">The good stuff</h2><Bone h={120} r={12} /></Panel>
      </div>
      <aside className="editor-aside"><Panel className="sk-pad"><h2 className="sk-title">Make it yours</h2><Bone h={180} r={14} /><Bone h={44} r={12} className="sk-gap-lg" /></Panel></aside>
    </div>
  </Busy>;
}

/** The storefront studio: its steps beside a live preview. */
export function SkStudio() {
  return <Busy label="Loading the studio">
    <div className="sk-between sk-after"><Bone w={230} h={32} /><div className="sk-row"><Bone w={110} h={40} r={10} /><Bone w={110} h={40} r={10} /></div></div>
    <div className="sk-studio">
      <Panel className="sk-pad">{times(6).map((index) => <Bone key={index} h={52} r={11} className="sk-gap-lg" />)}</Panel>
      <Panel className="sk-pad"><Bone h={520} r={14} /></Panel>
    </div>
  </Busy>;
}

// ---------------------------------------------------------------------------------------------- Sell

export function SkOrders() {
  return <Busy label="Loading orders" className="sk-ws">
    <header className="sk-ws-title"><h1>Orders</h1><Bone w={150} h={44} r={10} className="sk-push" /><Bone w={130} h={44} r={12} /></header>
    <section className="sk-box sk-flush">
      <Tabs names={["Purchases", "Abandoned checkouts"]} />
      <div className="sk-tools"><Bone h={44} r={10} className="sk-grow" />{times(2).map((index) => <Bone key={index} w={150} h={44} r={10} />)}</div>
      <Table columns={[["Order", "text"], ["Customer", "name"], ["Product", "item"], ["Date", "text"], ["Amount", "short"], ["Delivery", "pill"], ["Actions", "button"]]} rows={5} />
      <div className="sk-pages"><Bone w={150} h={12} /><Bone w={140} h={32} r={9} /></div>
    </section>
  </Busy>;
}

export function SkFulfilment() {
  return <Busy label="Loading fulfilment">
    <SkHeading eyebrow="FROM SUPPLIER TO DOORSTEP" title="Fulfilment" text="Every physical order in one queue. Open an order to buy it from CJ or your supplier, follow Printful and add tracking. We’ll keep the customer updated." />
    <div className="fulfil-tabs">{["Needs ordering", "Ordered", "Shipped", "Delivered", "Cancelled"].map((name, index) => <a key={name} className={index ? undefined : "active"}>{name}<span>–</span></a>)}</div>
    <Panel>{times(4).map((row) => <div key={row} className="sk-queue">
      <Bone w={56} h={56} r={9} /><div className="sk-grow"><Bone w={`${70 - (row % 3) * 9}%`} h={14} /><Bone w="44%" h={11} className="sk-gap" /><Bone w="38%" h={11} className="sk-gap" /></div>
      <div className="sk-wide-only"><Bone w={120} h={13} /><Bone w={90} h={11} className="sk-gap" /></div><Bone w={128} h={24} r={99} className="sk-wide-only" /><Bone w={56} h={15} />
    </div>)}</Panel>
  </Busy>;
}

/** An order's own page: what was bought, how it ships, and what the supplier charges. */
export function SkFulfilOrder() {
  return <Busy label="Loading order">
    <div className="sk-crumbs"><span>Fulfilment</span><span>/</span><span>Order details</span></div>
    <div className="sk-item sk-wrap"><h1 className="sk-order-title">Fulfil order</h1><Bone w={160} h={32} r={12} /><Bone w={170} h={32} r={12} /></div>
    <Bone w="min(420px, 90%)" h={12} className="sk-gap-lg" />
    <div className="sk-order">
      <div>
        <Panel className="sk-pad"><div className="sk-between"><div className="sk-item"><Bone w={94} h={94} r={12} /><div><Bone w={190} h={16} /><Bone w={110} h={11} className="sk-gap" /><Bone w={170} h={11} className="sk-gap" /></div></div><div><h3>Ship to</h3><Bone w={120} h={14} className="sk-gap" /><Bone w={140} h={11} className="sk-gap" /><Bone w={150} h={38} r={10} className="sk-gap" /></div></div><Bone w="60%" h={14} className="sk-gap-lg" /></Panel>
        <Panel className="sk-pad"><div className="sk-between"><h2 className="sk-title">Shipping method</h2><Bone w={150} h={38} r={10} /></div>{times(4).map((row) => <div key={row} className="sk-between sk-gap-lg"><Bone w="40%" h={14} /><Bone w="16%" h={14} /><Bone w={64} h={14} /></div>)}</Panel>
        <Panel className="sk-pad"><Bone w={220} h={16} /><Bone w="70%" h={11} className="sk-gap" /></Panel>
      </div>
      <Panel className="sk-pad"><h2 className="sk-title">CJ order estimate</h2>{times(4).map((row) => <div key={row} className="sk-between sk-gap-lg"><Bone w="45%" h={14} /><Bone w={70} h={14} /></div>)}<Bone h={46} r={11} className="sk-gap-lg" /><Bone h={46} r={11} className="sk-gap-lg" /><Bone h={46} r={11} className="sk-gap-lg" /></Panel>
    </div>
  </Busy>;
}

/** Apps that connect a supplier or a channel: a connection bar, tabs, then their work. */
function ConnectedApp({ label, eyebrow, title, text, tabs, children }: { label: string; eyebrow: string; title: string; text: string; tabs: string[]; children: React.ReactNode }) {
  return <Busy label={label}>
    <SkHeading eyebrow={eyebrow} title={title} text={text} />
    <Panel className="sk-pad"><div className="sk-item sk-wrap"><Bone w={48} h={48} r={14} /><div className="sk-grow"><Bone w={190} h={16} /><Bone w={260} h={11} className="sk-gap" /></div><Bone w={140} h={40} r={11} /><Bone w={110} h={40} r={11} /></div></Panel>
    <Tabs names={tabs} />
    {children}
  </Busy>;
}

export function SkPrintful() {
  return <ConnectedApp label="Loading Printful" eyebrow="PRINT ON DEMAND" title="Printful" text="Put your designs on tees, hoodies, mugs and more. Printful prints and ships each order, and tracking goes to your customer." tabs={["Make a product", "Orders", "Your Printful products"]}>
    <Panel className="sk-pad">
      <h2 className="sk-title">Choose a product</h2>
      <div className="sk-row"><Bone h={44} r={10} className="sk-grow" /><Bone w={200} h={44} r={10} /></div>
      <div className="sk-cards sk-small sk-gap-lg">{times(8).map((index) => <div className="sk-card-tile" key={index}><Bone h={150} r={0} /><div><Bone w="80%" h={13} /><Bone w="45%" h={10} className="sk-gap" /></div></div>)}</div>
    </Panel>
  </ConnectedApp>;
}

export function SkPinterest() {
  return <ConnectedApp label="Loading Pinterest" eyebrow="MARKETING" title="Pinterest" text="Find what people are searching for, turn your products into Pins, and let shoppers buy straight from Pinterest." tabs={["Overview", "Catalogue", "Pins", "Settings"]}>
    <Panel className="sk-pad"><h2 className="sk-title">Your storefronts on Pinterest</h2><List rows={2} thumb={0} /></Panel>
    <div className="sk-halves">{["Your account, last 30 days", "Purchases, last 30 days"].map((title) => <Panel key={title} className="sk-pad"><h2 className="sk-title">{title}</h2><Stats labels={["", " "]} note={false} /></Panel>)}</div>
  </ConnectedApp>;
}

export function SkGoogle() {
  return <ConnectedApp label="Loading Google Merchant Center" eyebrow="MARKETING" title="Google Merchant Center" text="List your products on Google, keep them up to date every day and see what Google approves." tabs={["Connection", "Products"]}>
    <Panel className="sk-pad">
      <div className="sk-between"><Bone w={200} h={17} /><Bone w={90} h={12} /></div>
      <div className="sk-row sk-gap-lg">{times(4).map((index) => <Bone key={index} w={130} h={34} r={99} />)}</div>
      <Lines widths={["70%", "52%"]} />
      <Bone w={170} h={42} r={11} className="sk-gap-lg" />
    </Panel>
  </ConnectedApp>;
}

export function SkMargins() {
  return <Busy label="Loading margins">
    <SkHeading eyebrow="WHAT EACH SALE REALLY EARNS" title="Margins" text="Supplier costs for every physical variant, the margin they leave, and which supplier prices are due a check." />
    <Stats labels={["Catalog margin", "Average profit per unit", "Low margin", "Loss making"]} />
    <Panel title="Product margins" meta={<div className="sk-row"><Bone w={120} h={38} r={10} /><Bone w={110} h={38} r={10} /></div>}>
      <div className="sk-tools"><Bone h={42} r={10} className="sk-grow" /><Bone w={160} h={42} r={10} /></div>
      <Table columns={[["Product", "item"], ["Retail", "short"], ["Total cost", "short"], ["Unit profit", "short"], ["Margin", "pill"], ["Status", "pill"], ["", "button"]]} rows={5} />
    </Panel>
  </Busy>;
}

// ---------------------------------------------------------------------------------------------- Grow

export function SkAnalytics() {
  return <Busy label="Loading analytics">
    <SkHeading eyebrow="HOW THE STORE IS DOING" title="Analytics" text="Sales over time, what sells, and where shoppers drop off." actions={1} />
    <div className="an-filters">{[230, 150, 190].map((width, index) => <Bone key={index} w={width} h={40} r={12} />)}</div>
    <div className="an-kpis">{times(4).map((index) => <div className="an-kpi" key={index}><Bone w={90} h={11} /><Bone w={130} h={30} className="sk-gap-lg" /><Bone w={110} h={11} className="sk-gap" /></div>)}</div>
    <Panel title="Sales trend" className="an-trend"><div className="an-chart-wrap"><div className="sk-area" /></div></Panel>
    <div className="an-split">
      <Panel title="Top products"><Table columns={[["Product", "text"], ["Orders", "short"], ["Revenue", "short"], ["Share", "text"]]} /></Panel>
      <Panel title="Checkout funnel" className="sk-pad-body">{times(4).map((index) => <div className="sk-bar-row" key={index}><Bone w={`${76 - index * 8}%`} h={12} /><Bone w={`${96 - index * 20}%`} h={10} r={99} /></div>)}</Panel>
    </div>
  </Busy>;
}

export function SkChannels() {
  return <Busy label="Loading channels">
    <SkHeading eyebrow="WHERE SHOPPERS FIND YOU" title="Channels" text="What each of your stores is connected to, and what’s next. Open a store to set one up." />
    <div className="sk-stats sk-channels">{["Google Merchant", "Pinterest", "Search Console", "TikTok pixel", "Meta pixel"].map((name) => <div key={name}><span>{name}</span><Bone w={56} h={22} /><Bone h={6} r={99} /></div>)}</div>
    <Panel>
      <div className="sk-tools"><Bone w={260} h={38} r={10} /><Bone w={220} h={38} r={10} className="sk-push" /></div>
      <Table columns={[["Store", "item"], ["Google Merchant", "pill"], ["Pinterest", "pill"], ["Search Console", "pill"], ["TikTok pixel", "pill"], ["Meta pixel", "pill"], ["", "button"]]} rows={4} />
    </Panel>
  </Busy>;
}

export function SkDiscounts() {
  return <Busy label="Loading sales and codes">
    <SkHeading eyebrow="A REASON TO BUY TODAY" title="Sales and codes" text="Set a sale up once and it starts and stops everywhere together. Or make a code on its own for a video." actions={1} />
    <Tabs names={["Sales", "Discount codes"]} />
    <Panel title="Your sales">
      <ListTools />
      <Table columns={[["Sale", "name"], ["Status", "pill"], ["Offer", "name"], ["Dates", "text"], ["Views", "short"], ["Orders", "short"], ["Revenue", "short"], ["", "button"]]} />
      <div className="sk-pages"><Bone w={130} h={12} /></div>
    </Panel>
  </Busy>;
}

export function SkSale() {
  return <Busy label="Loading the sale">
    <Bone w={140} h={14} className="sk-back" />
    <Bone w={280} h={32} className="sk-after" />
    <div className="sk-studio is-flipped">
      <div>{times(3).map((index) => <Panel key={index} className="sk-pad"><Bone w={170} h={16} /><Fields labels={[" ", "  "]} /></Panel>)}</div>
      <Panel className="sk-pad"><Bone h={360} r={14} /></Panel>
    </div>
  </Busy>;
}

/** Status filters, search and sort above a long list (components/record-list.tsx). */
function ListTools() {
  return <>
      <div className="sk-tools">{[62, 92, 90, 90].map((width, index) => <Bone key={index} w={width} h={34} r={99} />)}</div>
      <div className="sk-tools"><Bone h={40} r={10} className="sk-grow" /><Bone w={170} h={40} r={10} /><Bone w={150} h={40} r={10} /></div>
  </>;
}

export function SkCampaigns() {
  return <Busy label="Loading email campaigns">
    <SkHeading eyebrow="SELL TO PEOPLE WHO ASKED" title="Email campaigns" text="Write one email and send it to everyone on your list who said yes to hearing from you." />
    <Bone h={46} r={12} className="sk-after" />
    <CreateForm title="New email" labels={["Send to", "Subject", "Message", "Button label", "Button link"]} wide={["Send to", "Subject", "Message"]} />
    <Panel title="Your emails"><ListTools /><Table columns={[["Email", "name"], ["Status", "pill"], ["To", "text"], ["Reached", "text"], ["", "buttons"]]} rows={3} /></Panel>
  </Busy>;
}

export function SkSubscribers() {
  return <Busy label="Loading subscribers">
    <SkHeading eyebrow="PEOPLE WHO ASKED TO HEAR FROM YOU" title="Subscribers" text="Visitors swap their email for a free download. Those who tick the box can hear about launches and offers." />
    <section className="workspace-panel sk-panel sk-pad"><h2 className="sk-title">Free download</h2><Bone h={42} r={10} /><Bone w="60%" h={11} className="sk-gap-lg" /></section>
    <Stats labels={["Subscribers", "Open to offers", "Opt-in rate", "Unsubscribed"]} />
    <Panel title="Your subscribers"><ListTools /><Table columns={[["Email", "text"], ["Marketing emails", "pill"], ["Lists", "pill"], ["Downloads", "short"], ["Joined", "text"]]} rows={10} /><div className="sk-pages"><Bone w={130} h={12} /></div></Panel>
  </Busy>;
}

/** The welcome series editor: the sequence, the email being written and its preview. */
export function SkAutomations() {
  return <Busy label="Loading email automations" className="sk-bleed">
    <div className="sk-bleed-pad">
      <Bone w={150} h={12} />
      <div className="sk-between sk-gap-lg"><div className="sk-row"><h1 className="sk-h1">Welcome series</h1><Bone w={160} h={38} r={10} /></div><div className="sk-row"><Bone w={110} h={40} r={10} /><Bone w={120} h={40} r={10} /></div></div>
      <Bone w={340} h={12} className="sk-gap-lg" />
      <div className="sk-thirds is-panes">
        <div className="sk-box"><h2>Sequence</h2>{times(4).map((index) => <Bone key={index} h={70} r={11} className="sk-gap-lg" />)}</div>
        <div className="sk-box"><Bone w={200} h={18} /><Fields labels={["Subject", "Preview text", "Message"]} wide={["Subject", "Preview text", "Message"]} /><Bone h={120} r={11} className="sk-gap-lg" /></div>
        <div className="sk-box"><h2>Live preview</h2><Bone h={380} r={12} className="sk-gap-lg" /></div>
      </div>
    </div>
  </Busy>;
}

/** Email senders and domains: a full-width page with tabs, filters and one table. */
function TablePage({ label, title, text, actions = 0, tabs, columns }: { label: string; title: string; text?: string; actions?: number; tabs: string[]; columns: [string, Cell][] }) {
  return <Busy label={label} className="sk-bleed">
    <div className="sk-bleed-pad">
      <div className="sk-between"><div><h1 className="sk-h1">{title}</h1>{text && <p className="sk-sub">{text}</p>}</div>
        {actions > 0 && <div className="sk-row">{times(actions).map((index) => <Bone key={index} w={160} h={42} r={11} />)}</div>}</div>
      <Tabs names={tabs} />
      <div className="sk-row"><Bone h={42} r={10} className="sk-grow" /><Bone w={170} h={42} r={10} /><Bone w={170} h={42} r={10} /></div>
      <div className="sk-box sk-flush sk-gap-lg"><Table columns={columns} rows={4} /><div className="sk-pages"><Bone w={130} h={12} /><Bone w={110} h={32} r={9} /></div></div>
    </div>
  </Busy>;
}

export function SkEmailSender() {
  return <TablePage label="Loading email senders" title="Email senders" tabs={["All stores", "Needs attention", "Ready"]}
    columns={[["Store", "item"], ["Sending domain", "text"], ["Status", "pill"], ["Action", "button"], ["", "short"]]} />;
}

export function SkDomains() {
  return <TablePage label="Loading domains" title="Domains" actions={1} tabs={["All domains", "Needs attention", "Connected"]}
    columns={[["Domain", "name"], ["Assigned to", "text"], ["Status", "pill"], ["Action", "button"]]} />;
}

export function SkPopups() {
  return <Busy label="Loading pop-ups">
    <SkHeading eyebrow="CAMPAIGNS ON YOUR STOREFRONTS" title="Pop-ups" text="Black Friday, Christmas, a sign-up offer or a new arrival: pick a template, set the dates, and it switches itself on and off." />
    <Panel title="Start from a template" className="sk-pad-body"><div className="sk-cards sk-small">{times(5).map((index) => <div className="sk-card-tile" key={index}><Bone h={84} r={0} /><div><Bone w="70%" h={13} /><Bone w="90%" h={10} className="sk-gap" /></div></div>)}</div></Panel>
    <Panel title="Your pop-ups"><List rows={3} thumb={0} actions={[70, 70, 90]} /></Panel>
  </Busy>;
}

export function SkAffiliates() {
  return <Busy label="Loading affiliates">
    <SkHeading eyebrow="CREATORS WHO SELL FOR YOU" title="Affiliates" text="Give each creator their own link and a commission. See the visits and sales they bring, and what you owe them." />
    <CreateForm title="New affiliate" labels={["Name", "Email", "Code", "Commission", "Their link opens"]} wide={["Their link opens"]} />
    <Panel title="Your affiliates"><Table columns={[["Affiliate", "name"], ["Visits", "short"], ["Orders", "short"], ["Sales", "short"], ["Commission", "text"], ["", "buttons"]]} rows={3} /></Panel>
  </Busy>;
}

export function SkGiftCards() {
  return <Busy label="Loading gift cards">
    <SkHeading eyebrow="A PRESENT THAT BRINGS NEW CUSTOMERS" title="Gift cards" text="Shoppers buy gift cards on your storefront and the code is emailed to the person they choose. You can issue cards yourself too." />
    <Stats labels={["Cards sold on your storefronts", "Unspent balance", "Turn on gift card sales"]} />
    <CreateForm title="Issue a gift card" labels={["Amount", "Storefront", "Their name", "Their email", "Message"]} wide={["Message"]} />
    <Panel title="Your gift cards"><Table columns={[["Code", "text"], ["For", "name"], ["Balance", "short"], ["Status", "pill"], ["", "button"]]} rows={3} /></Panel>
  </Busy>;
}

export function SkReviews() {
  return <Busy label="Loading reviews">
    <SkHeading eyebrow="FROM PEOPLE WHO BOUGHT" title="Reviews" text="Buyers are asked once, a few days after their order arrives. Publish the reviews you want on your product pages." />
    <Stats labels={["Waiting for you", "Published", "Average rating", "All reviews"]} />
    <Panel>
      <div className="sk-tools">{times(3).map((index) => <Bone key={index} w={104} h={34} r={99} />)}</div>
      {times(3).map((index) => <div className="sk-line-row" key={index}><div className="sk-grow"><Bone w={96} h={13} /><Bone w="68%" h={12} className="sk-gap" /><Bone w="48%" h={12} className="sk-gap" /></div><Bone w={90} h={32} r={9} /><Bone w={70} h={32} r={9} /></div>)}
    </Panel>
  </Busy>;
}

export function SkLinks() {
  return <Busy label="Loading short links">
    <SkHeading eyebrow="LINKS PEOPLE CAN TYPE" title="Short links" text="Readable links for videos and captions. They use your store’s own web address when it’s connected, and count the clicks and sales each one brings in." />
    <CreateForm title="New short link" labels={["Where it goes", "Short name", "Traffic source", "Label"]} button={190} />
    <Panel title="Your links"><Table columns={[["Link", "name"], ["Opens", "text"], ["Clicks", "short"], ["Sales", "short"], ["", "buttons"]]} /></Panel>
  </Busy>;
}

// ---------------------------------------------------------------------------------------------- Setup

export function SkSetup() {
  return <Busy label="Loading your setup guide">
    <Bone w={90} h={11} />
    <h1 className="sk-h1 sk-gap">Setup guide</h1>
    <div className="sk-row sk-gap-lg sk-after"><Bone w={220} h={42} r={11} /><Bone w={260} h={10} r={99} /></div>
    <div className="sk-studio">
      <Panel className="sk-pad">{times(7).map((index) => <div className="sk-item sk-gap-lg" key={index}><Bone w={24} h={24} r={99} /><Bone w="70%" h={13} /></div>)}</Panel>
      <Panel className="sk-pad"><Bone w={52} h={52} r={14} /><Bone w={260} h={24} className="sk-gap-lg" /><Lines widths={["82%", "64%"]} /><Bone w={170} h={44} r={11} className="sk-gap-lg" /></Panel>
    </div>
  </Busy>;
}

export function SkConnections() {
  return <Busy label="Loading connections">
    <SkHeading eyebrow="YOUR ACCOUNTS" title="Connections" text="Payments, print on demand, Pinterest, Google and suppliers: every account PodStore works with, in one place." />
    <Tabs names={["Accounts", "Assistants"]} />
    <Panel title="Accounts"><List rows={4} actions={[100]} /></Panel>
    <Panel title="Suppliers"><List rows={2} actions={[100]} /></Panel>
  </Busy>;
}

export function SkSettings() {
  return <Busy label="Loading store settings">
    <SkHeading eyebrow="MAKE YOURSELF AT HOME" title="Store settings" text="A few details that make this space yours." />
    <Panel className="sk-pad"><h2 className="sk-title">The face of your studio</h2><Fields labels={["Store name", "Support email", "Tagline"]} wide={["Tagline"]} /><Bone w={150} h={44} r={11} className="sk-gap-lg" /></Panel>
    <Panel className="sk-pad"><h2 className="sk-title">Payments</h2><List rows={1} actions={[140]} /></Panel>
  </Busy>;
}

export function SkTax() {
  return <Busy label="Loading sales tax">
    <SkHeading eyebrow="YOU SELL, WE WORK IT OUT" title="Sales tax" text="You’re the seller, so tax registrations and filings are yours. PodStore adds sales tax and VAT at checkout only where you tell us you’re registered, warns you as you near a threshold, and gives you the numbers to file." />
    <Stats labels={["Collecting tax", "Collected, last 12 months", "Places to look at"]} />
    <Tabs names={["Setup", "Thresholds", "Report"]} />
    {times(3).map((index) => <Panel key={index} className="sk-pad"><div className="sk-item"><Bone w={40} h={40} r={11} /><div className="sk-grow"><Bone w={180} h={16} /><Bone w="56%" h={11} className="sk-gap" /></div><Bone w={120} h={36} r={10} /></div></Panel>)}
  </Busy>;
}

export function SkBilling() {
  return <Busy label="Loading plans and billing">
    <Bone w={110} h={11} />
    <Bone w={380} h={38} className="sk-gap-lg" />
    <Bone w={300} h={13} className="sk-gap-lg sk-after" />
    <div className="sk-halves">{times(2).map((index) => <Panel key={index} className="sk-pad">
      <Bone w={46} h={46} r={13} /><Bone w={130} h={22} className="sk-gap-lg" /><Bone w={150} h={38} className="sk-gap-lg" /><Lines widths={["86%", "74%", "80%", "62%", "70%"]} /><Bone h={46} r={12} className="sk-gap-lg" />
    </Panel>)}</div>
  </Busy>;
}

// ---------------------------------------------------------------------------------------------- Platform owner

export function SkPlatform() {
  return <Busy label="Loading platform controls">
    <Panel title="PodStore itself" className="sk-pad-body">
      <div className="sk-halves">{times(6).map((index) => <div className="sk-item" key={index}><Bone w={26} h={26} r={99} /><div className="sk-grow"><Bone w="52%" h={13} /><Bone w="80%" h={10} className="sk-gap" /></div></div>)}</div>
    </Panel>
    <Panel className="sk-pad"><Bone w={110} h={11} /><h1 className="sk-h1 sk-gap">Platform controls</h1><Bone w="58%" h={12} className="sk-gap-lg" /><div className="sk-row sk-gap-lg"><Bone w={120} h={28} r={99} /><Bone w={140} h={28} r={99} /></div></Panel>
    <div className="sk-cards">{times(6).map((index) => <div className="sk-card-tile" key={index}><div>
      <div className="sk-between"><Bone w={44} h={44} r={12} /><Bone w={44} h={24} r={99} /></div>
      <Bone w="60%" h={16} className="sk-gap-lg" /><Bone w="92%" h={11} className="sk-gap-lg" /><Bone w="74%" h={11} className="sk-gap" />
    </div></div>)}</div>
  </Busy>;
}

export function SkCustomers() {
  return <Busy label="Loading customers" className="sk-customers">
    <header><h1 className="sk-h1">Customers</h1><p className="sk-sub">The people who run stores on PodStore. Their shoppers are not listed here.</p></header>
    <section className="sk-box sk-flush">
      <div className="sk-tools"><Bone w={320} h={38} r={10} /><Bone w={240} h={40} r={10} className="sk-push" /></div>
      <Table columns={[["Customer", "item"], ["Status", "pill"], ["Products", "short"], ["Orders", "short"], ["Sales", "short"], ["Joined", "text"], ["Last sign-in", "text"], ["", "button"]]} rows={6} />
    </section>
    <section className="sk-box"><h2>Signups, last 30 days</h2><Stats labels={["", " ", "  ", "   "]} note={false} /></section>
  </Busy>;
}

export function SkCustomer() {
  return <Busy label="Loading the customer" className="sk-customers">
    <Panel className="sk-pad"><div className="sk-item sk-wrap"><Bone w={64} h={64} r={99} /><div className="sk-grow"><Bone w={220} h={24} /><Bone w={280} h={12} className="sk-gap" /></div><Bone w={140} h={40} r={10} /></div></Panel>
    <Stats labels={["Products", "Orders", "Sales", "Last sign-in"]} note={false} />
    <div className="sk-studio is-flipped">
      <div>{["Latest products", "Latest orders"].map((title) => <Panel key={title} title={title}><List rows={3} actions={[60]} /></Panel>)}</div>
      <Panel className="sk-pad"><Lines widths={["60%", "88%", "72%", "80%", "56%", "76%"]} /></Panel>
    </div>
  </Busy>;
}

/** Any page without an outline of its own: a heading and a panel of rows. */
export function SkGeneric() {
  return <Busy label="Loading your workspace">
    <div className="admin-page-heading"><div><Bone w={140} h={11} /><Bone w={240} h={36} className="sk-gap-lg" /><Bone w={320} h={12} className="sk-gap" /></div></div>
    <section className="workspace-panel sk-panel"><div className="panel-heading"><Bone w={160} h={16} /><Bone w={80} h={12} /></div><List rows={4} /></section>
  </Busy>;
}

/** The outline for each page, by address. A new admin page needs its line here and a loading.tsx. */
export const OUTLINES: Record<string, () => React.ReactNode> = {
  "/admin": SkDashboard,
  "/admin/affiliates": SkAffiliates,
  "/admin/analytics": SkAnalytics,
  "/admin/apps": SkApps,
  "/admin/automations": SkAutomations,
  "/admin/billing": SkBilling,
  "/admin/campaigns": SkCampaigns,
  "/admin/channels": SkChannels,
  "/admin/connections": SkConnections,
  "/admin/customers": SkCustomers,
  "/admin/discounts": SkDiscounts,
  "/admin/domains": SkDomains,
  "/admin/email-sender": SkEmailSender,
  "/admin/fulfillment": SkFulfilment,
  "/admin/gift-cards": SkGiftCards,
  "/admin/google-merchant": SkGoogle,
  "/admin/links": SkLinks,
  "/admin/margins": SkMargins,
  "/admin/orders": SkOrders,
  "/admin/pinterest": SkPinterest,
  "/admin/platform": SkPlatform,
  "/admin/popups": SkPopups,
  "/admin/printful": SkPrintful,
  "/admin/products": SkCatalog,
  "/admin/research": SkResearch,
  "/admin/reviews": SkReviews,
  "/admin/settings": SkSettings,
  "/admin/setup": SkSetup,
  "/admin/site": SkStorefronts,
  "/admin/stores": SkStores,
  "/admin/subscribers": SkSubscribers,
  "/admin/tax": SkTax,
  "/admin/templates": SkTemplates,
};

/** Pages under another page's address: editors and single records. */
const NESTED: [string, () => React.ReactNode][] = [
  ["/admin/products/", SkEditor],
  ["/admin/site/", SkStudio],
  ["/admin/discounts/sale/", SkSale],
  ["/admin/customers/", SkCustomer],
  ["/admin/fulfillment/", SkFulfilOrder],
];

export function SkPage({ path }: { path: string }) {
  const Outline = OUTLINES[path] ?? NESTED.find(([prefix]) => path.startsWith(prefix))?.[1] ?? SkGeneric;
  return <Outline />;
}
