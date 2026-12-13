import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, Calendar, MapPin, Phone, User, ArrowDownToLine, ArrowLeft, ArrowRight, Bot, Check, CheckCircle2,
  ChevronDown, ClipboardList, CloudUpload, CreditCard, ExternalLink, Eye, FileSpreadsheet,
  Globe, LayoutDashboard, Leaf, LogOut, Menu, Package, Plus, Search,
  ShoppingBag, Sparkles, Store as StoreIcon, Tag, Trash2, TrendingUp,
  Upload, Users, X
} from 'lucide-react'
import { api, hasToken, logout, type Analytics, type Category, type Order, type Product, type Store } from './api'
import PublicStorefront from './PublicStorefront'

type Page = 'overview'|'mystore'|'catalog'|'orders'|'assistant'|'setup'
type MyStoreTab = 'details'|'theme'|'preview'
type OrdersTab = 'store'|'customer'
const themeOptions = [
  {id:'modern-clean',name:'Modern Fresh',desc:'Bright, airy and versatile',color:'#18794e',bg:'#effaf3'},
  {id:'premium-dark',name:'Forest Luxe',desc:'Deep green with premium contrast',color:'#123b2a',bg:'#e9f4ed'},
  {id:'fresh-grocery',name:'Market Garden',desc:'Natural, friendly and organic',color:'#4d8d38',bg:'#f3fae9'},
  {id:'elegant-boutique',name:'Botanical Boutique',desc:'Soft sage with editorial spacing',color:'#758b65',bg:'#f4f4ed'}
]
const defaultCategories = ['Electronics','Clothing','Groceries','Home & Kitchen']
const money = (n: string|number) => `₹${Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`
function WorkspaceApp({ onSignOut, initialEmail }: { onSignOut: () => void; initialEmail?: string }) {
  const [page,setPage] = useState<Page>('overview')
  const [myStoreTab,setMyStoreTab] = useState<MyStoreTab>('details')
  const [ordersTab,setOrdersTab] = useState<OrdersTab>('store')
  const [storeSwitcherOpen,setStoreSwitcherOpen] = useState(false)
  const [mobileNav,setMobileNav] = useState(false)
  const [store,setStore] = useState<Store|null>(null)
  const [stores,setStores] = useState<Store[]>([])
  const [products,setProducts] = useState<Product[]>([])
  const [categories,setCategories] = useState<Category[]>([])
  const [analytics,setAnalytics] = useState<Analytics|null>(null)
  const [orders,setOrders] = useState<Order[]>([])
  const [myOrders,setMyOrders] = useState<Order[]>([])
  const [loading,setLoading] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const [workflowChoice,setWorkflowChoice] = useState(false)
  const [setupStep,setSetupStep] = useState(0)
  const [setup,setSetup] = useState({name:'',slug:'',email:'',phone:'',address:'',city:'',region:'',country:'India',postalCode:'',businessType:'General retail',description:''})
  const [logo,setLogo] = useState('')
  const [bannerUrl,setBannerUrl] = useState('')
  const [logoUpload,setLogoUpload] = useState<File|null>(null)
  const [bannerUpload,setBannerUpload] = useState<File|null>(null)
  const [categoryNames,setCategoryNames] = useState<string[]>(defaultCategories)
  const [newCategory,setNewCategory] = useState('')
  const [selectedTheme,setSelectedTheme] = useState('modern-clean')
  const [themeColor,setThemeColor] = useState('#18794e')
  const [themeBg,setThemeBg] = useState('#effaf3')
  const [themeFont,setThemeFont] = useState('Inter, sans-serif')
  const [themeLayout,setThemeLayout] = useState('grid')
  const [themeSections,setThemeSections] = useState<string[]>(['hero','categories','products','contact'])
  const [productSearch,setProductSearch] = useState('')
  const [newProduct,setNewProduct] = useState({name:'',sku:'',description:'',price:'',stock:'',category:'',image_url:''})
  const [productModal,setProductModal] = useState(false)
  const [pendingImportFile,setPendingImportFile] = useState<File|null>(null)
  const [importFromSetup,setImportFromSetup] = useState(false)
  const [importPreview,setImportPreview] = useState<Awaited<ReturnType<typeof api.importProducts>>|null>(null)
  const [csvDragging,setCsvDragging] = useState(false)
  const [csvFileName,setCsvFileName] = useState('')
  const [publicStoreData,setPublicStoreData] = useState<any>(null)
  const [chatInput,setChatInput] = useState('')
  const [chatLoading,setChatLoading] = useState(false)
  const [accountOpen,setAccountOpen] = useState(false)
  const [retryQuestion,setRetryQuestion] = useState('')
  const [chat,setChat] = useState<{role:'assistant'|'user';text:string;source?:string}[]>([
    {role:'assistant',text:'Ask about products, categories and inventory in your connected store. Sales and revenue answers are unavailable until reliable order analytics exist.'}
  ])
  const [storefrontQuery,setStorefrontQuery] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [toast,setToast] = useState('')
  const [userEmail,setUserEmail] = useState(initialEmail || '')

  const notify = (s:string) => { setToast(s); window.setTimeout(()=>setToast(''),3000) }
  const clearWorkspaceData = () => { setStore(null); setStores([]); setProducts([]); setCategories([]); setAnalytics(null); setOrders([]); setMyOrders([]); setUserEmail('') }
  const signOut = () => { logout(); clearWorkspaceData(); onSignOut() }
  const run = async <T,>(fn:()=>Promise<T>, success?:string):Promise<T|null> => {
    setLoading(true); setError('')
    try { const result = await fn(); if(success) notify(success); return result }
    catch(e) { const message = e instanceof Error ? e.message : 'Something went wrong'; setError(message); return null }
    finally { setLoading(false) }
  }
  const loadStoreData = async (selected:Store) => {
    setProducts([]); setCategories([]); setAnalytics(null)
    setStore(selected); setSelectedTheme(selected.theme || 'modern-clean')
    const cfg=selected.theme_settings||{}
    setThemeColor(typeof cfg.primary_color==='string'?cfg.primary_color:'#18794e')
    setThemeBg(typeof cfg.background_color==='string'?cfg.background_color:'#effaf3')
    setThemeFont(typeof cfg.font_family==='string'?cfg.font_family:'Inter, sans-serif')
    setThemeLayout(typeof cfg.layout==='string'?cfg.layout:'grid')
    setThemeSections(Array.isArray(cfg.homepage_sections)?cfg.homepage_sections as string[]:['hero','categories','products','contact'])
    const results = await Promise.allSettled([api.products(selected.slug),api.categories(selected.slug),api.analytics(selected.slug),api.storeOrders(selected.slug)])
    if(results[0].status==='fulfilled') setProducts(results[0].value)
    else setError('Products could not load: '+String(results[0].reason))
    if(results[1].status==='fulfilled') setCategories(results[1].value)
    if(results[2].status==='fulfilled') setAnalytics(results[2].value)
    if(results[3].status==='fulfilled') setOrders(results[3].value)
    else setOrders([])
  }
  const refreshStores = async () => {
    const data = await api.stores()
    const list = Array.isArray(data) ? data : data.results
    setStores(list)
    if(list.length) { setStore(null); setProducts([]); setCategories([]); setAnalytics(null); setWorkflowChoice(true); setPage('overview') }
    else { clearWorkspaceData(); setWorkflowChoice(false); setPage('setup') }
  }
  useEffect(()=>{ const expired=()=>{clearWorkspaceData();onSignOut()};window.addEventListener('smartstore:auth-expired',expired);return()=>window.removeEventListener('smartstore:auth-expired',expired) },[])
  useEffect(()=>{ if(page==='mystore'&&myStoreTab==='preview'&&store?.is_published){api.publicStore(store.slug).then(setPublicStoreData).catch(()=>setPublicStoreData(null))} else setPublicStoreData(null) },[page,myStoreTab,store?.slug,store?.is_published])
  useEffect(()=>{if(page==='orders'&&hasToken())api.myOrders().then(setMyOrders).catch(e=>setError(e instanceof Error?e.message:'Could not load customer orders.'))},[page,store?.slug])
  useEffect(()=>{ if(hasToken()) { run(async()=>{ await api.me().then(u=>setUserEmail(u.email)); await refreshStores() }) } },[])
  const title = ({overview:'Overview',mystore:'My Store',setup:'Create your store',catalog:'Products',orders:'Orders',assistant:'AI Assistant'} as Record<Page,string>)[page]
  const businessDescription=typeof store?.business_info==='string'?store.business_info:String(store?.business_info?.description||'')
  const storefrontProducts:Product[]=publicStoreData?.products||products.filter(p=>!p.is_demo)
  const storefrontCategories:Category[]=publicStoreData?.categories||categories
  const filteredProducts = useMemo(()=>products.filter(p=>`${p.name} ${p.sku||''} ${p.description||''}`.toLowerCase().includes(productSearch.toLowerCase())),[products,productSearch])
  const nextOrderStatuses:Record<string,string[]>={placed:['confirmed','cancelled'],confirmed:['processing','cancelled'],processing:['shipped','cancelled'],shipped:['delivered'],delivered:[],cancelled:[]}
  const publicAppOrigin=(import.meta.env.VITE_PUBLIC_APP_URL||'').trim()||window.location.origin
  const publicStoreUrl=store?new URL(`/store/${store.slug}`,publicAppOrigin).toString():''
  async function copyStoreUrl(){try{await navigator.clipboard.writeText(publicStoreUrl);notify('Public store URL copied')}catch{setError('Clipboard access is unavailable. Copy the public URL shown in the dashboard.')}}
  async function shareStoreUrl(){try{if(navigator.share)await navigator.share({title:store?.name||'Store',url:publicStoreUrl});else await copyStoreUrl()}catch(e){if(e instanceof Error&&e.name!=='AbortError')setError('Store link could not be shared.')}}
  async function downloadStoreQr(){try{const image=await fetch(`https://api.qrserver.com/v1/create-qr-code/?size=512x512&format=png&data=${encodeURIComponent(publicStoreUrl)}`);if(!image.ok)throw new Error();const blob=await image.blob();const objectUrl=URL.createObjectURL(blob);const link=document.createElement('a');link.href=objectUrl;link.download=`${store?.slug||'store'}-qr.png`;link.click();window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}catch{setError('QR download could not be reached. Check your network and retry.')}}

  async function createStore(e?:React.FormEvent) {
    e?.preventDefault()
    if(!setup.name.trim() || !setup.email.includes('@')) { setError('Enter a store name and a valid contact email.'); return }
    const businessInfo={business_type:setup.businessType,description:setup.description,address:{street:setup.address,city:setup.city,region:setup.region,country:setup.country,postal_code:setup.postalCode}}
    const created=await run(()=>api.createStore({name:setup.name,logo,banner_url:bannerUrl,contact_email:setup.email,phone:setup.phone,business_info:businessInfo}),'Store created')
    if(created) {
      let savedStore=created
      if(logoUpload||bannerUpload) savedStore=await run(()=>api.uploadStoreAssets(created.id,logoUpload,bannerUpload))||created
      setWorkflowChoice(false); setStore(savedStore); setStores(prev=>[...prev.filter(x=>x.id!==savedStore.id),savedStore]); setCategories([]); setProducts([]); setSetupStep(1); setPage('setup')
      setSelectedTheme('modern-clean')
      notify('Store created. Choose categories, then add real products or import a file.')
    }
  }

  async function saveCategories():Promise<boolean> {
    if(!store) return false
    const existing=new Set(categories.map(c=>c.name.toLowerCase()))
    const names=categoryNames.filter(n=>!existing.has(n.toLowerCase()))
    if(names.length) {
      const created=await run(()=>api.bulkCategories(store.slug,names),'Categories saved')
      if(!created) return false
    }
    try { setCategories(await api.categories(store.slug)); return true }
    catch(e) { setError(e instanceof Error?e.message:'Could not reload saved categories.'); return false }
  }

  async function createOneProduct() {
    if(!store || !newProduct.name || !newProduct.sku || newProduct.price==='' || newProduct.stock==='') { setError('Name, SKU, price and stock are required.'); return }
    const payload = {name:newProduct.name,sku:newProduct.sku,description:newProduct.description,price:newProduct.price,stock:Number(newProduct.stock),category:newProduct.category?Number(newProduct.category):null,image_url:newProduct.image_url,is_active:true}
    const created = await run(()=>api.createProduct(store.slug,payload),'Product added')
    if(created) { setProducts(p=>[created,...p]); setProductModal(false); setNewProduct({name:'',sku:'',description:'',price:'',stock:'',category:'',image_url:''}) }
  }
  function downloadTemplate() {
    const category=(categories[0]?.name||'REPLACE_WITH_EXISTING_CATEGORY').replace(/"/g,'""')
    const quote=(value:string)=>`"${value.replace(/"/g,'""')}"`
    const csv=['name,price,stock,category,sku,description,image_url',
      `Sample Green Tea,199.00,10,${quote(category)},,Loose leaf green tea,`,
      `Sample Herbal Tea,149.00,8,${quote(category)},,Caffeine-free herbal blend,`
    ].join('\r\n')+'\r\n'
    const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'})); const a=document.createElement('a'); a.href=url; a.download='smartstore-products-template.csv'; a.click(); URL.revokeObjectURL(url)
  }
  async function downloadExcelTemplate() {
    if(!store) { notify('Create or select a store to download its Excel template.'); return }
    const blob=await run(()=>api.downloadXlsxTemplate(store.slug))
    if(!blob) return
    const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='smartstore-products-template.xlsx'; a.click(); window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  function openCsvImport() {
    if(!store) { notify('Save store details first, then import products.'); return }
    setImportFromSetup(true)
    setPage('catalog')
    window.setTimeout(()=>fileRef.current?.click(),0)
  }
  async function importCsv(file:File) {
    if(!store) { notify('Create or select a store before importing products.'); return }
    setCsvFileName(file.name); setImportPreview(null); setPendingImportFile(null); setError('')
    const preview=await run(()=>api.importProducts(store.slug,file,false))
    if(!preview) return
    setImportPreview(preview)
    setPendingImportFile(preview.valid_rows>0?file:null)
  }
  function cancelImport() {
    setImportPreview(null); setPendingImportFile(null); setCsvFileName(''); setError(''); setImportFromSetup(false)
    if(fileRef.current) fileRef.current.value=''
  }
  async function confirmImport() {
    if(!store || !pendingImportFile || !importPreview?.valid_rows) return
    const result=await run(()=>api.importProducts(store.slug,pendingImportFile,true))
    if(!result) return
    try {
      const refreshed=await api.products(store.slug)
      setProducts(refreshed); setPendingImportFile(null)
      if(fileRef.current) fileRef.current.value=''
      if(importFromSetup && result.successful_rows>0 && result.failed_rows===0) {
        setImportPreview(null); setCsvFileName(''); setImportFromSetup(false)
        setSetupStep(3); setPage('setup')
        notify(`Imported ${result.successful_rows} product(s). Choose a theme and publish your store.`)
        return
      }
      setImportPreview(result)
      notify(`Backend confirmed ${result.successful_rows} imported product(s).`)
    } catch(e) {
      setError(`Import was confirmed, but the product list could not be refreshed: ${e instanceof Error?e.message:'request failed'}`)
    }
  }

  async function saveStoreDetails() {
    if(!store) return
    const updated = await run(()=>api.updateStore(store.id, {
      name: store.name,
      contact_email: store.contact_email || '',
      phone: store.phone || '',
      business_info: store.business_info || '',
      banner_url: store.banner_url || '',
      logo: store.logo || ''
    }), 'Store details saved')
    if(updated) setStore(updated)
  }
  async function uploadStoreImages() {
    if(!store||(!logoUpload&&!bannerUpload)) return
    const updated=await run(()=>api.uploadStoreAssets(store.id,logoUpload,bannerUpload),'Store images uploaded')
    if(updated) { setStore(updated);setStores(old=>old.map(item=>item.id===updated.id?updated:item));setLogoUpload(null);setBannerUpload(null) }
  }
  async function saveTheme(id=selectedTheme) {
    if(!store) { setSelectedTheme(id); notify('Theme preview selected. Create a store to save it.'); return false }
    const settings={...(store.theme_settings||{}),primary_color:themeColor,background_color:themeBg,font_family:themeFont,layout:themeLayout,homepage_sections:themeSections}
    const result=await run(()=>api.updateTheme(store.slug,id,settings),'Theme saved')
    if(result) setStore({...store,theme:id,theme_settings:settings})
    return Boolean(result)
  }
  async function toggleHomeSection(section:string) {
    const next=themeSections.includes(section)?themeSections.filter(x=>x!==section):[...themeSections,section]
    setThemeSections(next)
    if(!store) { notify('Save a store before persisting homepage sections.'); return }
    const settings={...(store.theme_settings||{}),primary_color:themeColor,background_color:themeBg,font_family:themeFont,layout:themeLayout,homepage_sections:next}
    const saved=await run(()=>api.updateTheme(store.slug,selectedTheme,settings),'Homepage sections saved')
    if(saved) setStore({...store,theme_settings:settings})
    else setThemeSections(themeSections)
  }
  async function publishStore() {
    if(!store) return false
    const result=await run(()=>api.publish(store.slug),'Store published')
    if(result?.is_published) setStore({...store,is_published:true})
    return Boolean(result?.is_published)
  }
  async function saveProductEdit(p:Product,field:'stock'|'price',value:string) {
    if(!store) return
    const updated=await run(()=>api.updateProduct(store.slug,p.id,{[field]:field==='stock'?Number(value):value}))
    if(updated) setProducts(old=>old.map(x=>x.id===updated.id?updated:x))
  }
  async function deleteProduct(p:Product) {
    if(!store || !window.confirm(`Delete ${p.name}?`)) return
    const result=await run(()=>api.deleteProduct(store.slug,p.id),'Product deleted')
    if(result!==null) setProducts(old=>old.filter(x=>x.id!==p.id))
  }
  async function updateOrder(orderNumber:string,nextStatus:string) {
    if(!store) return
    const updated=await run(()=>api.updateOrderStatus(store.slug,orderNumber,nextStatus),'Order status updated')
    if(updated) setOrders(current=>current.map(order=>order.id===updated.id?updated:order))
  }
  async function collectCod(orderNumber:string) {
    if(!store) return
    const updated=await run(()=>api.collectCodPayment(store.slug,orderNumber),'COD collection recorded')
    if(updated) setOrders(current=>current.map(order=>order.id===updated.id?updated:order))
  }
  async function cancelMyOrder(orderNumber:string) {
    const updated=await run(()=>api.cancelMyOrder(orderNumber),'Order cancelled and stock restored')
    if(updated) { setMyOrders(current=>current.map(order=>order.id===updated.id?updated:order)); setOrders(current=>current.map(order=>order.id===updated.id?updated:order)) }
  }
  async function sendAssistantQuestion(question:string, includeUser=true) {
    if(!store || !question.trim() || chatLoading) return
    if(includeUser) setChat(old=>[...old,{role:'user',text:question}])
    setChatLoading(true); setRetryQuestion('')
    try {
      const result=await api.aiChat(store.slug,question)
      const evidence=result.evidence
      const sales=evidence.sales_reports as any
      const lowStock=Array.isArray(evidence.low_stock)?evidence.low_stock as {name:string;stock:number}[]:[]
      const periodEvidence=(period:any)=>`${period.start_date} through ${period.end_date_exclusive} (exclusive): ${period.order_count} orders, order value ${period.order_value}; records ${(period.supporting_orders||[]).map((o:any)=>`#${o.id} ${o.status} ${o.order_value}`).join(', ')||'none'}${period.supporting_orders_truncated?' (first 50 shown)':''}`
      const source=sales?`${evidence.product_count} real products, ${Array.isArray(evidence.category_names)?evidence.category_names.length:0} categories, ${lowStock.length} low-stock items (${lowStock.map(p=>`${p.name}: ${p.stock}`).join(', ')||'none'}). Today: ${periodEvidence(sales.today)}. This week: ${periodEvidence(sales.this_week)}. Last week: ${periodEvidence(sales.last_week)}. This month: ${periodEvidence(sales.this_month)}. Top products this month: ${(sales.this_month.top_products||[]).map((p:any)=>`${p.name} (${p.units} units, ${p.order_value})`).join(', ')||'no order line items'}. Currency ${sales.currency}; ${sales.order_value_note}`:`${evidence.product_count} real product records and ${lowStock.length} low-stock items.`
      setChat(old=>[...old,{role:'assistant',text:result.answer,source}])
    } catch(e) {
      setChat(old=>[...old,{role:'assistant',text:e instanceof Error?e.message:'Assistant request failed. Please retry.'}])
      setRetryQuestion(question)
    } finally { setChatLoading(false) }
  }
  async function askAssistant(e:React.FormEvent) {
    e.preventDefault()
    const question=chatInput.trim()
    if(!question) return
    setChatInput('')
    if(!store) { setChat(old=>[...old,{role:'assistant',text:'Connect to a store first. I cannot query store data until a store is selected.'}]); return }
    await sendAssistantQuestion(question)
  }

  const navItems:{id:Page;label:string;icon:any}[]=[
    {id:'overview',label:'Overview',icon:LayoutDashboard},
    {id:'mystore',label:'My Store',icon:StoreIcon},
    {id:'catalog',label:'Products',icon:Package},
    {id:'orders',label:'Orders',icon:ClipboardList},
    {id:'assistant',label:'AI Assistant',icon:Bot},
  ]
  const baseTheme=themeOptions.find(t=>t.id===selectedTheme)||themeOptions[0]
  const theme={...baseTheme,color:themeColor||baseTheme.color,bg:themeBg||baseTheme.bg}

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav?'sidebar-open':''}`}>
      <div className="brand"><div className="brand-icon"><Leaf size={22}/></div><div><strong>smartstore<span>.ai</span></strong><small>Commerce workspace</small></div><button className="mobile-close" onClick={()=>setMobileNav(false)}><X size={18}/></button></div>
      <button type="button" className="workspace-switch" aria-expanded={storeSwitcherOpen} onClick={()=>setStoreSwitcherOpen(v=>!v)} style={{width:'100%',background:'#fff',textAlign:'left',marginBottom:storeSwitcherOpen?'8px':'24px'}}><div className="store-avatar"><StoreIcon size={17}/></div><div className="workspace-name"><b>{store?.name||'Select a store'}</b><small>{store?.is_published?'Live store':store?'Draft store':stores.length?`${stores.length} store(s) available`:'No store yet'}</small></div><ChevronDown size={15}/></button>
      {storeSwitcherOpen&&<div className="panel" style={{padding:'8px',marginBottom:'16px'}}>
        {stores.map(s=><button key={s.id} type="button" className={`nav-item ${store?.id===s.id?'active':''}`} onClick={async()=>{await loadStoreData(s);setWorkflowChoice(false);setStoreSwitcherOpen(false);setMobileNav(false)}}><StoreIcon size={15}/><span>{s.name}</span></button>)}
        <button type="button" className="nav-item" onClick={()=>{setSetupStep(0);setPage('setup');setStoreSwitcherOpen(false);setMobileNav(false)}}><Plus size={15}/><span>Create new store</span></button>
      </div>}
      <nav className="nav-group owner-main-nav" aria-label="Owner navigation">{navItems.map(n=><button key={n.id} className={`nav-item ${page===n.id?'active':''}`} onClick={()=>{setPage(n.id);setMobileNav(false);setError('')}}><n.icon size={17}/><span>{n.label}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="profile-row"><div className="profile-avatar">{(userEmail||'S').slice(0,1).toUpperCase()}</div><div className="profile-copy"><b>{userEmail||'Store owner'}</b><small>Owner workspace</small></div><button className="icon-btn small" title="Sign out" onClick={signOut}><LogOut size={15}/></button></div></div>
    </aside>
    {mobileNav&&<button className="nav-scrim" onClick={()=>setMobileNav(false)} aria-label="Close navigation"/>}
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="icon-btn mobile-menu" onClick={()=>setMobileNav(true)}><Menu size={20}/></button><div className="breadcrumbs"><span>Workspace</span><span className="slash">/</span><b>{title}</b></div></div><div className="topbar-actions"><button className="top-avatar" aria-label="Account menu" aria-expanded={accountOpen} onClick={()=>setAccountOpen(v=>!v)}>{(userEmail||'S').slice(0,1).toUpperCase()}</button>{accountOpen&&<div className="panel top-popover"><b>{userEmail||'Account'}</b><p>Signed in account</p><button className="btn ghost full" onClick={signOut}><LogOut size={15}/> Sign out</button></div>}</div></header>
      <div className="page-wrap">
        {error&&<div className="alert error"><X size={17}/><span>{error}</span><button onClick={()=>setError('')}><X size={15}/></button></div>}
        {notice&&<div className="alert success"><CheckCircle2 size={17}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}
        {page==='overview'&&<section className="page-content">
          <div className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-dot"/> YOUR COMMERCE, SIMPLIFIED</div><h1>Good things grow here<span>.</span></h1><p className="subhead">Your store at a glance. Keep products moving and customers coming back.</p></div></div>
          {store&&<div className="panel public-url-panel"><div className="panel-heading"><div><h2>Your public store URL</h2><p>{store.is_published?'Share this link with your customers.':'Publish your store to make this URL available to customers.'}</p></div><Globe size={19}/></div><code className="public-url-value">{publicStoreUrl}</code><div className="button-row"><button className="btn primary" disabled={!store.is_published} onClick={()=>window.open(publicStoreUrl,'_blank','noopener,noreferrer')}><ExternalLink size={15}/> Visit Store</button><button className="btn secondary" onClick={copyStoreUrl}>Copy Store URL</button><button className="btn secondary" onClick={shareStoreUrl}>Share Store</button><button className="btn secondary" onClick={downloadStoreQr}>Download QR Code</button></div></div>}
          {!store&&!stores.length&&<div className="connect-banner"><div className="banner-icon"><StoreIcon size={23}/></div><div><h3>Create your first store</h3><p>Set up your store details, add categories, import products, and publish to customers.</p></div><button className="btn primary" onClick={()=>{setSetupStep(0);setPage('setup')}}>Create a store <ArrowRight size={16}/></button></div>}
          {workflowChoice&&<div className="panel profile-choice"><div className="panel-heading"><div><h2>Choose how to continue</h2><p>Open a store connected to your account or create a new website.</p></div></div><div className="profile-choice-list">{stores.map(s=><button className="quick-action" key={s.id} onClick={async()=>{await loadStoreData(s);setWorkflowChoice(false)}}><span className="quick-action-icon"><StoreIcon/></span><span><b>{s.name}</b><small>/{s.slug} · {s.is_published?"Published":"Draft"}</small></span><ArrowRight size={15}/></button>)}</div></div>}
          <div className="metric-grid"><Metric icon={<TrendingUp/>} label="Revenue (last 30 days)" value={analytics?money(analytics.revenue):'—'} change={analytics?'From your store analytics':'Select a store'} tone="green"/><Metric icon={<ShoppingBag/>} label="Orders" value={analytics?String(analytics.orders):'—'} change={analytics?`${analytics.pending_orders} pending`:'Select a store'} tone="blue"/><Metric icon={<Package/>} label="Products" value={String(products.filter(p=>!p.is_demo).length)} change="Real catalogue items" tone="amber"/><Metric icon={<Activity/>} label="Low stock" value={String(analytics?.low_stock?.length??products.filter(p=>!p.is_demo&&p.stock<=(p.low_stock_threshold??5)).length)} change="Needs attention" tone="red"/></div>
          <div className="panel quick-panel"><div className="panel-heading"><div><h2>Quick actions</h2><p>Keep your store moving</p></div></div><QuickAction icon={<Package/>} title="Add a product" detail="Create a new catalogue item" onClick={()=>{setPage('catalog');setProductModal(true)}}/><QuickAction icon={<FileSpreadsheet/>} title="Import a spreadsheet" detail="Bring in products from CSV or Excel" onClick={()=>setPage('catalog')}/><QuickAction icon={<StoreIcon/>} title="Manage store & theme" detail="Edit branding, theme and publish" onClick={()=>{setMyStoreTab('theme');setPage('mystore')}}/><QuickAction icon={<Bot/>} title="Ask your AI assistant" detail="Explore available store insights" onClick={()=>setPage('assistant')}/></div>
          <div className="lower-grid"><div className="panel"><div className="panel-heading"><div><h2>Inventory watch</h2><p>Items that may need replenishment</p></div><button className="text-btn" onClick={()=>setPage('catalog')}>View catalogue <ArrowRight size={14}/></button></div>{(analytics?.low_stock?.length?analytics.low_stock:products.filter(p=>!p.is_demo&&p.stock<=(p.low_stock_threshold??5)).map(p=>({id:p.id,name:p.name,stock:p.stock}))).length===0?<Empty icon={<CheckCircle2/>} title="Inventory looks healthy" text="No low-stock products found in the loaded data."/>:(analytics?.low_stock||products.filter(p=>!p.is_demo&&p.stock<=(p.low_stock_threshold??5))).map((p:any)=><div className="inventory-row" key={p.id}><div className="product-mini">{p.name.slice(0,1)}</div><div className="inventory-copy"><b>{p.name}</b><small>Inventory level</small></div><span className="stock-pill">{p.stock} left</span></div>)}</div><div className="panel"><div className="panel-heading"><div><h2>Store checklist</h2><p>Your launch essentials</p></div><span className="count-chip">{[!!store,!!categories.length,!!products.length,!!store?.is_published].filter(Boolean).length}/4</span></div>{[['Store details',!!store],['Categories',!!categories.length],['First product',!!products.length],['Publish storefront',!!store?.is_published]].map(([label,done]:any)=><div className="check-row" key={label}><span className={done?'check-icon done':'check-icon'}>{done?<Check size={13}/>:<span/>}</span><span>{label}</span><b>{done?'Done':'To do'}</b></div>)}<button className="btn secondary full" onClick={()=>{if(store){setMyStoreTab('preview');setPage('mystore')}else{setSetupStep(0);setPage('setup')}}}>{store?'Open My Store':'Start setup'} <ArrowRight size={15}/></button></div></div>
        </section>}
        {page==='setup'&&<section className="page-content narrow-page"><div className="page-heading"><div><div className="eyebrow">START SOMETHING GOOD</div><h1>Create your store</h1><p>Set up the essentials first. You can refine the details later.</p></div><span className="step-count">STEP {Math.min(setupStep+1,4)} OF 4</span></div><div className="wizard-steps">{['Store details','Categories','Products','Theme & launch'].map((s,i)=><div key={s} className={`wizard-step ${setupStep===i?'current':setupStep>i?'complete':''}`}><span>{setupStep>i?<Check size={14}/>:i+1}</span><small>{s}</small></div>)}</div><div className="panel wizard-panel">
          {setupStep===0&&<form onSubmit={createStore}><div className="section-title"><h2>Tell us about your business</h2><p>A unique public URL is generated automatically from your store name.</p></div><div className="form-grid"><Field label="Store name *"><input required minLength={2} value={setup.name} onChange={e=>setSetup({...setup,name:e.target.value})} placeholder="e.g. Chetan's Corner"/></Field><div className="field"><label>Public URL</label><div className="muted">/{setup.name.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'your-store'} (unique suffix added automatically if needed)</div></div><Field label="Business type *"><select value={setup.businessType} onChange={e=>setSetup({...setup,businessType:e.target.value})}>{['General retail','Groceries','Fashion & clothing','Electronics','Home & kitchen','Beauty & wellness','Agriculture','Other'].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Contact email *"><input required type="email" value={setup.email} onChange={e=>setSetup({...setup,email:e.target.value})} placeholder="you@business.com"/></Field><Field label="Phone number"><input value={setup.phone} onChange={e=>setSetup({...setup,phone:e.target.value})} placeholder="+91 98765 43210"/></Field><Field label="Street address"><input value={setup.address} onChange={e=>setSetup({...setup,address:e.target.value})} placeholder="Street and building"/></Field><Field label="City"><input value={setup.city} onChange={e=>setSetup({...setup,city:e.target.value})}/></Field><Field label="State / region"><input value={setup.region} onChange={e=>setSetup({...setup,region:e.target.value})}/></Field><Field label="Country"><input value={setup.country} onChange={e=>setSetup({...setup,country:e.target.value})}/></Field><Field label="Postal code"><input value={setup.postalCode} onChange={e=>setSetup({...setup,postalCode:e.target.value})}/></Field><Field label="Logo URL (optional)"><input type="url" value={logo} onChange={e=>setLogo(e.target.value)} placeholder="https://..."/></Field><Field label="Upload logo image"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>setLogoUpload(e.currentTarget.files?.[0]||null)}/></Field><Field label="Banner URL (optional)"><input type="url" value={bannerUrl} onChange={e=>setBannerUrl(e.target.value)} placeholder="https://..."/></Field><Field label="Upload banner image"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>setBannerUpload(e.currentTarget.files?.[0]||null)}/></Field><Field label="Short description"><input value={setup.description} onChange={e=>setSetup({...setup,description:e.target.value})} placeholder="What makes your store special?"/></Field></div><div className="wizard-footer"><span className="muted">Required fields are marked *</span><button className="btn primary" type="submit" disabled={loading}>Create store <ArrowRight size={16}/></button></div></form>}
          {setupStep===1&&<><div className="section-title"><h2>Choose your categories</h2><p>Pick categories that match your products. Add your own whenever you need.</p></div><div className="category-choice-grid">{[...new Set([...defaultCategories,...categoryNames])].map(c=><button key={c} className={`category-choice ${categoryNames.includes(c)?'chosen':''}`} onClick={()=>setCategoryNames(old=>old.includes(c)?old.filter(x=>x!==c):[...old,c])}><span className="category-choice-icon"><Tag size={18}/></span><span><b>{c}</b><small>{c==='Groceries'?'Food and daily essentials':c==='Electronics'?'Devices and accessories':c==='Clothing'?'Apparel and accessories':c==='Home & Kitchen'?'Useful things for home':'Custom product group'}</small></span><span className="choice-check">{categoryNames.includes(c)&&<Check size={13}/>}</span></button>)}</div><div className="inline-add"><input value={newCategory} onChange={e=>setNewCategory(e.target.value)} placeholder="Add a custom category"/><button className="btn secondary" onClick={()=>{const n=newCategory.trim();if(n&&!categoryNames.some(x=>x.toLowerCase()===n.toLowerCase()))setCategoryNames([...categoryNames,n]);setNewCategory('')}}><Plus size={15}/> Add</button></div><div className="wizard-footer"><button className="btn ghost" onClick={()=>setSetupStep(0)}><ArrowLeft size={15}/> Back</button><button className="btn primary" onClick={async()=>{if(await saveCategories())setSetupStep(2)}}>Save categories <ArrowRight size={15}/></button></div></>}
          {setupStep===2&&<><div className="section-title"><h2>Import your products</h2><p>Download a template or import your CSV/XLSX product list now, or add products later from the Products tab.</p></div><div className="import-box"><div className="import-box-icon"><FileSpreadsheet size={22}/></div><div><h3>Upload a product spreadsheet</h3><p>Download the CSV or Excel template, fill it in, then import it into this store.</p><div className="button-row"><button className="text-btn" onClick={downloadTemplate}><ArrowDownToLine size={15}/> CSV template</button><button className="text-btn" onClick={downloadExcelTemplate}><ArrowDownToLine size={15}/> Excel template</button></div><button className="btn secondary" onClick={openCsvImport}><Upload size={15}/> Import CSV or Excel now</button></div></div><div className="wizard-footer"><button className="btn ghost" onClick={()=>setSetupStep(1)}><ArrowLeft size={15}/> Back</button><button className="btn primary" onClick={()=>setSetupStep(3)}>Choose a theme <ArrowRight size={15}/></button></div></>}
          {setupStep===3&&<><div className="section-title"><h2>Make it feel like your brand</h2><p>Pick a starting point. Colours and layout can be changed later.</p></div><div className="theme-grid">{themeOptions.map(t=><button key={t.id} className={`theme-card ${selectedTheme===t.id?'selected':''}`} onClick={()=>setSelectedTheme(t.id)}><div className="theme-mock" style={{background:t.bg}}><div className="mock-head" style={{background:t.color}}/><div className="mock-title" style={{background:t.color}}/><div className="mock-cards"><i/><i/><i/></div></div><div className="theme-card-copy"><div><b>{t.name}</b><small>{t.desc}</small></div>{selectedTheme===t.id&&<CheckCircle2 size={18}/>}</div></button>)}</div><div className="wizard-footer"><button className="btn ghost" onClick={()=>setSetupStep(2)}><ArrowLeft size={15}/> Back</button><div className="button-row"><button className="btn secondary" onClick={()=>saveTheme()}><Eye size={15}/> Save theme</button><button className="btn primary" onClick={async()=>{if(await saveTheme()&&await publishStore()){setMyStoreTab('preview');setPage('mystore')}}}>Publish store <Globe size={15}/></button></div></div></>}
        </div></section>}
        {page==='catalog'&&<section className="page-content"><div className="page-heading"><div><div className="eyebrow">YOUR INVENTORY</div><h1>Products &amp; categories</h1><p>Manage product details, stock and pricing from one place.</p></div><div className="button-row"><button className="btn secondary" onClick={downloadTemplate}><ArrowDownToLine size={16}/> CSV template</button><button className="btn secondary" onClick={downloadExcelTemplate}><ArrowDownToLine size={16}/> Excel template</button><button className="btn secondary" onClick={()=>fileRef.current?.click()}><Upload size={16}/> Import CSV</button><button className="btn primary" onClick={()=>setProductModal(true)}><Plus size={16}/> Add product</button></div></div><div className="metric-grid compact"><Metric icon={<Package/>} label="Total products" value={String(products.filter(p=>!p.is_demo).length)} change="Real products from API" tone="green"/><Metric icon={<Tag/>} label="Categories" value={String(categories.length)} change="Store categories" tone="blue"/><Metric icon={<Activity/>} label="Low stock" value={String(products.filter(p=>!p.is_demo&&p.stock<=(p.low_stock_threshold??5)).length)} change="At or below threshold" tone="red"/><Metric icon={<TrendingUp/>} label="Active products" value={String(products.filter(p=>p.is_active!==false).length)} change="Available in catalogue" tone="amber"/></div><div className="panel import-csv-panel"><div className="panel-heading"><div><h2>Import products from CSV</h2><p>Preview and validate rows before writing them to this store.</p></div><FileSpreadsheet size={19}/></div><input ref={fileRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={e=>{const file=e.currentTarget.files?.[0];if(file)void importCsv(file);e.currentTarget.value=''}}/><div className={`csv-dropzone ${csvDragging?'dragging':''}`} onDragOver={e=>{e.preventDefault();setCsvDragging(true)}} onDragLeave={()=>setCsvDragging(false)} onDrop={e=>{e.preventDefault();setCsvDragging(false);const file=e.dataTransfer.files?.[0];if(file)void importCsv(file)}}><CloudUpload size={25}/><b>Drop a CSV file here</b><span>or choose a file from your computer (up to 10 MB)</span><button className="btn secondary" type="button" onClick={()=>fileRef.current?.click()}>Choose CSV file</button><small>Required columns: name, price, stock, category. Optional: sku, description, image_url.</small></div><div className="csv-import-help"><span>Category values must match an existing category in this store. Add missing categories using the Categories list below before importing.</span><div className="button-row"><button className="text-btn" onClick={downloadTemplate}><ArrowDownToLine size={15}/> CSV template</button><button className="text-btn" onClick={downloadExcelTemplate}><ArrowDownToLine size={15}/> Excel template</button></div></div>{error&&<div className="alert error" role="alert">{error}</div>}{loading&&csvFileName&&<div className="import-loading" role="status">Validating {csvFileName}…</div>}{importPreview&&<><div className="import-preview-heading"><div><b>{csvFileName||'CSV preview'}</b><small>Showing up to {importPreview.preview.length} valid preview row(s)</small></div><div className="import-counts"><span className="valid-count">{importPreview.valid_rows} valid</span><span className={importPreview.failed_rows?'invalid-count':'valid-count'}>{importPreview.failed_rows} invalid</span></div></div>{importPreview.preview.length>0&&<div className="table-scroll csv-preview-table"><table><thead><tr><th>CSV row</th><th>Name</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th></tr></thead><tbody>{importPreview.preview.map((row,i)=><tr key={`${row.name}-${i}`}><td>{i+2}</td><td>{row.name}</td><td>{row.sku||'—'}</td><td>{row.category_name}</td><td>{row.price}</td><td>{row.stock}</td></tr>)}</tbody></table></div>}{importPreview.errors.length>0&&<div className="csv-errors" aria-live="polite"><b>Rows to fix</b>{importPreview.errors.map((item,i)=><div key={`${item.row}-${i}`}><strong>Row {item.row}{item.sku?` · SKU ${item.sku}`:''}:</strong> {item.errors.join('; ')}</div>)}</div>}{importPreview.successful_rows>0&&<div className="alert success">Backend confirmed {importPreview.successful_rows} imported product(s). Product list refreshed from the API.</div>}{importPreview.valid_rows===0&&importPreview.successful_rows===0&&<div className="alert info">No valid rows to import. Fix the CSV errors and choose the file again.</div>}<div className="import-actions">{importPreview.successful_rows>0?<><button className="btn ghost" onClick={cancelImport}>Done</button><button className="btn secondary" onClick={()=>{cancelImport();fileRef.current?.click()}}>Import another file</button><button className="btn primary" onClick={()=>{cancelImport();setMyStoreTab('theme');setPage('mystore')}}>Next: Theme &amp; publish <ArrowRight size={15}/></button></>:<><button className="btn ghost" onClick={cancelImport}>Cancel</button><button className="btn primary" disabled={loading||!pendingImportFile||importPreview.valid_rows===0} onClick={confirmImport}>{loading?'Importing…':`Confirm import ${importPreview.valid_rows} valid row(s)`}</button></>}</div></>}</div><div className="panel catalog-panel"><div className="catalog-toolbar"><div className="search-box"><Search size={17}/><input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search products or SKU"/></div></div><div className="category-chips"><span>Categories</span>{categories.map(c=><button key={c.id} onClick={()=>setProductSearch(c.name)}>{c.name}</button>)}<button className="add-chip" onClick={async()=>{const name=window.prompt('New category name?');if(name&&store){const c=await run(()=>api.createCategory(store.slug,name),'Category added');if(c)setCategories(old=>[...old,c])}}}><Plus size={13}/> Add category</button></div><div className="table-scroll"><table><thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead><tbody>{filteredProducts.map(p=><tr key={p.id}><td><div className="product-cell">{p.image_url?<img src={p.image_url} alt="" onError={e=>{e.currentTarget.style.display='none'}}/>:<div className="product-placeholder"><ShoppingBag size={17}/></div>}<div><b>{p.name} {p.is_demo&&<span className="badge gray">Demo</span>}</b><small>{p.description||'No description'}</small></div></div></td><td><code>{p.sku||'—'}</code></td><td>{categories.find(c=>c.id===p.category)?.name||'Uncategorised'}</td><td><input className="table-edit price-edit" aria-label={`Price for ${p.name}`} defaultValue={String(p.price)} onBlur={e=>{if(e.target.value!==String(p.price))saveProductEdit(p,'price',e.target.value)}}/></td><td><input className={`table-edit stock-edit ${p.stock<=(p.low_stock_threshold??5)?'warning-stock':''}`} aria-label={`Stock for ${p.name}`} defaultValue={String(p.stock)} type="number" min="0" onBlur={e=>{if(e.target.value!==String(p.stock))saveProductEdit(p,'stock',e.target.value)}}/></td><td><span className={`status-pill ${p.is_active===false?'inactive':'active'}`}>{p.is_active===false?'Inactive':'Active'}</span></td><td><button className="icon-btn danger-icon" title="Delete product" onClick={()=>deleteProduct(p)}><Trash2 size={16}/></button></td></tr>)}</tbody></table>{filteredProducts.length===0&&<Empty icon={<Package/>} title="No matching products" text="Try another search or add a product to your catalogue."/>}</div></div></section>}
        {page==='mystore'&&<section className="page-content">
          <div className="page-heading"><div><div className="eyebrow">STORE MANAGEMENT</div><h1>{store?store.name:'My Store'}</h1><p>Manage store details, branding, theme, and storefront publishing.</p></div>{store&&<div className="button-row">{store.is_published&&<span className="status-pill active"><i/> Published</span>}{store.is_published&&<button className="btn secondary" onClick={()=>window.open(publicStoreUrl,'_blank','noopener,noreferrer')}><ExternalLink size={15}/> Visit Store</button>}<button className="btn primary" onClick={publishStore}><Globe size={16}/> {store.is_published?'Republish store':'Publish store'}</button></div>}</div>
          {!store?<div className="panel">{stores.length?<><h2>Select a store to manage</h2><div className="profile-choice-list">{stores.map(s=><button className="quick-action" key={s.id} onClick={async()=>{await loadStoreData(s);setWorkflowChoice(false)}}><span className="quick-action-icon"><StoreIcon/></span><span><b>{s.name}</b><small>/{s.slug} · {s.is_published?'Published':'Draft'}</small></span><ArrowRight size={15}/></button>)}</div></>:<><Empty icon={<StoreIcon/>} title="No store yet" text="Create your first store to edit details, pick a theme, and publish."/><button className="btn primary" onClick={()=>{setSetupStep(0);setPage('setup')}}>Create a store <ArrowRight size={15}/></button></>}</div>:<>
          <nav className="editor-subnav" aria-label="My Store sections">
            <button className={myStoreTab==='details'?'active':''} onClick={()=>setMyStoreTab('details')}>Details &amp; branding</button>
            <button className={myStoreTab==='theme'?'active':''} onClick={()=>setMyStoreTab('theme')}>Theme &amp; layout</button>
            <button className={myStoreTab==='preview'?'active':''} onClick={()=>setMyStoreTab('preview')}>Preview &amp; publish</button>
          </nav>
          {myStoreTab==='details'&&<>
            <div className="panel public-url-panel"><div className="panel-heading"><div><h2>Your public store URL</h2><p>{store.is_published?'Share this link with your customers.':'Publish your store to make this URL available to customers.'}</p></div><Globe size={19}/></div><code className="public-url-value">{publicStoreUrl}</code><div className="button-row"><button className="btn primary" disabled={!store.is_published} onClick={()=>window.open(publicStoreUrl,'_blank','noopener,noreferrer')}><ExternalLink size={15}/> Visit Store</button><button className="btn secondary" onClick={copyStoreUrl}>Copy Store URL</button><button className="btn secondary" onClick={shareStoreUrl}>Share Store</button><button className="btn secondary" onClick={downloadStoreQr}>Download QR Code</button></div></div>
            <div className="panel"><div className="panel-heading"><div><h2>Brand details</h2><p>Changes to the fields below are saved to your store record.</p></div><StoreIcon size={18}/></div><div className="form-stack"><Field label="Store name"><input value={store.name} onChange={e=>setStore({...store,name:e.target.value})}/></Field><Field label="Contact email"><input value={store.contact_email||''} onChange={e=>setStore({...store,contact_email:e.target.value})}/></Field><Field label="Phone"><input value={store.phone||''} onChange={e=>setStore({...store,phone:e.target.value})}/></Field><Field label="Logo URL"><input type="url" value={store.logo||''} onChange={e=>setStore({...store,logo:e.target.value})}/></Field><Field label="Banner URL"><input type="url" value={store.banner_url||''} onChange={e=>setStore({...store,banner_url:e.target.value})}/></Field><Field label="Upload or replace logo"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>setLogoUpload(e.currentTarget.files?.[0]||null)}/></Field><Field label="Upload or replace banner"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>setBannerUpload(e.currentTarget.files?.[0]||null)}/></Field><Field label="Business information"><textarea value={businessDescription} onChange={e=>setStore({...store,business_info:{...(typeof store.business_info==='object'&&store.business_info?store.business_info:{}),description:e.target.value}})}/></Field><div className="button-row"><button className="btn primary" disabled={loading} onClick={saveStoreDetails}>Save details <Check size={15}/></button><button className="btn secondary" disabled={loading||(!logoUpload&&!bannerUpload)} onClick={uploadStoreImages}><Upload size={15}/> Upload images</button></div></div></div>
          </>}
          {myStoreTab==='theme'&&<>
            <div className="panel theme-settings-panel"><div className="form-grid"><Field label="Primary colour"><input type="color" value={themeColor} onChange={e=>setThemeColor(e.target.value)}/></Field><Field label="Background colour"><input type="color" value={themeBg} onChange={e=>setThemeBg(e.target.value)}/></Field><Field label="Font"><select value={themeFont} onChange={e=>setThemeFont(e.target.value)}><option>Inter, sans-serif</option><option>Arial, sans-serif</option><option>Georgia, serif</option><option>system-ui, sans-serif</option></select></Field><Field label="Product layout"><select value={themeLayout} onChange={e=>setThemeLayout(e.target.value)}><option value="grid">Grid</option><option value="list">List</option></select></Field></div><div className="feature-tags">{[['hero','Hero'],['categories','Categories'],['products','Products'],['contact','Contact footer']].map(([id,label])=><label key={id}><input type="checkbox" checked={themeSections.includes(id)} onChange={()=>toggleHomeSection(id)}/> {label}</label>)}</div></div>
            <div className="theme-grid">{themeOptions.map(t=><button key={t.id} className={`theme-card ${selectedTheme===t.id?'selected':''}`} onClick={()=>setSelectedTheme(t.id)}><div className="theme-mock large" style={{background:t.bg}}><div className="mock-head" style={{background:t.color}}/><div className="mock-hero" style={{background:`linear-gradient(115deg,${t.color},${t.bg})`}}/><div className="mock-title" style={{background:t.color}}/><div className="mock-cards"><i/><i/><i/></div></div><div className="theme-card-copy"><div><b>{t.name}</b><small>{t.desc}</small></div>{selectedTheme===t.id&&<CheckCircle2 size={18}/>}</div></button>)}</div>
            <div className="button-row" style={{marginTop:'14px'}}><button className="btn primary" disabled={loading} onClick={()=>saveTheme()}><Check size={15}/> Save theme ({theme.name})</button><button className="btn secondary" onClick={()=>setMyStoreTab('preview')}>Preview storefront <ArrowRight size={15}/></button></div>
          </>}
          {myStoreTab==='preview'&&<>
            <div className={`storefront-shell theme-${selectedTheme} layout-${themeLayout}`} style={{'--shop-accent':theme.color,'--shop-bg':theme.bg,fontFamily:themeFont} as React.CSSProperties}><div className="shop-top"><div className="shop-logo">{(store.logo_image||store.logo)?<img src={store.logo_image||store.logo} alt=""/>:<Leaf size={19}/>}<b>{store.name}</b></div><div className="shop-links"><button onClick={()=>setStorefrontQuery('')}>Home</button><button onClick={()=>setStorefrontQuery('')}>All products</button><button onClick={()=>setMyStoreTab('details')}>Contact</button></div></div>{themeSections.includes('hero')&&(store.banner_image||store.banner_url)&&<img className="store-banner" src={store.banner_image||store.banner_url} alt="Store banner"/>}<div className="shop-hero" style={{display:themeSections.includes('hero')?'':'none'}}><div><span className="badge green">WELCOME TO OUR STORE</span><h2>{store.name}, made for you.</h2><p>{businessDescription||'Thoughtful picks for your everyday life.'}</p><button className="btn primary" onClick={()=>document.getElementById('shop-products')?.scrollIntoView({behavior:'smooth'})}>Shop collection <ArrowRight size={16}/></button></div><div className="shop-hero-art"><div className="art-circle"><Leaf size={55}/></div><div className="art-card"><ShoppingBag size={25}/><b>Good things inside</b><small>Thoughtfully picked</small></div></div></div><div className="shop-category-row" style={{display:themeSections.includes('categories')?'':'none'}}>{storefrontCategories.map(c=><button key={c.id} onClick={()=>setStorefrontQuery(c.name)}>{c.name}<ArrowRight size={13}/></button>)}</div><div id="shop-products" className="shop-products-head" style={{display:themeSections.includes('products')?'':'none'}}><div><span className="eyebrow">THE COLLECTION</span><h2>Popular picks</h2></div><div className="search-box"><Search size={15}/><input value={storefrontQuery} onChange={e=>setStorefrontQuery(e.target.value)} placeholder="Search products"/></div></div><div className="shop-product-grid" style={{display:themeSections.includes('products')?'':'none'}}>{storefrontProducts.filter(p=>p.is_active!==false&&`${p.name} ${p.description||''} ${storefrontCategories.find(c=>c.id===p.category)?.name||''}`.toLowerCase().includes(storefrontQuery.toLowerCase())).map(p=><div className="shop-product-card" key={p.id}><div className="shop-product-img">{p.image_url?<img src={p.image_url} alt={p.name}/>:<ShoppingBag size={30}/>}<span>{p.stock>0?'IN STOCK':'OUT OF STOCK'}</span></div><div className="shop-product-info"><small>{storefrontCategories.find(c=>c.id===p.category)?.name||'Essentials'}</small><h3>{p.name}</h3><p>{p.description}</p><div><b>{money(p.price)}</b></div></div></div>)}</div>{storefrontProducts.length===0&&<Empty icon={<ShoppingBag/>} title="Your first products go here" text="Add products in the Products page to populate your storefront."/>}<div className="shop-footer" style={{display:themeSections.includes('contact')?'':'none'}}><b>{store.name}</b><span>Contact {store.contact_email||'store owner'}</span></div></div>
          </>}
          </>}
        </section>}
        {page==='orders'&&<section className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">FULFILMENT</div>
              <h1>Orders</h1>
              <p>Saved orders and verified payment states from Django.</p>
            </div>
            <button className="btn secondary" onClick={async()=>{if(store){await loadStoreData(store)}api.myOrders().then(setMyOrders).catch(e=>setError(String(e)))}}>Refresh orders <ArrowRight size={15}/></button>
          </div>
          <nav className="editor-subnav" aria-label="Orders tabs">
            <button className={ordersTab==='store'?'active':''} onClick={()=>setOrdersTab('store')}>{store?`${store.name} orders (${orders.length})`:`Store orders (${orders.length})`}</button>
            <button className={ordersTab==='customer'?'active':''} onClick={()=>setOrdersTab('customer')}>Customer orders ({myOrders.length})</button>
          </nav>

          {ordersTab==='customer'&&<div className="panel">
            <div className="panel-heading">
              <div>
                <h2>My customer orders</h2>
                <p>Orders placed by your signed-in account.</p>
              </div>
              <ShoppingBag size={18}/>
            </div>
            {myOrders.length ? myOrders.map(order => (
              <div className="section-row" key={`mine-${order.id}`}>
                <div>
                  <b>{order.order_number} · {order.store_name}</b>
                  <small>{order.items.map(item=>`${item.name} × ${item.quantity}`).join(', ')} · {order.created_at.slice(0,10)}</small>
                  <small>Fulfilment: {order.status} · Payment: {order.payment_status} ({order.payment_method.toUpperCase()}) · Total: {money(order.total)}</small>
                </div>
                {['placed','confirmed'].includes(order.status) && !['paid','authorized'].includes(order.payment_status) && (
                  <button className="btn ghost" onClick={()=>cancelMyOrder(order.order_number)}>Cancel</button>
                )}
              </div>
            )) : <Empty icon={<ClipboardList/>} title="No customer orders yet" text="Orders placed by this account will appear here."/>}
          </div>}

          {ordersTab==='store'&&<div className="panel">
            <div className="panel-heading">
              <div>
                <h2>{store ? `${store.name} orders` : 'Store orders'}</h2>
                <p>Only orders for stores you can access are returned by the API.</p>
              </div>
              <span className="badge green">{orders.length} saved</span>
            </div>

            {orders.length ? (
              <div className="orders-container">
                {orders.map(order => (
                  <div className="order-card-modern" key={order.id}>
                    {/* 1. Header */}
                    <div className="order-card-header">
                      <div className="order-header-id">
                        <Package size={16} className="order-id-icon"/>
                        <span className="order-id-text">{order.order_number}</span>
                      </div>
                      <div className="order-header-badges">
                        <span className={`order-status-badge ${order.status}`}>{order.status}</span>
                        <span className={`order-payment-pill ${order.payment_status}`}>{order.payment_status}</span>
                      </div>
                    </div>

                    {/* 2. Customer Information */}
                    <div className="order-customer-section">
                      <span className="order-info-chip">
                        <User size={13}/>
                        <strong>{order.customer_name}</strong>
                      </span>
                      <span className="order-customer-divider">·</span>
                      <span className="order-info-chip">
                        <Phone size={13}/>
                        <span>{order.customer_phone}</span>
                      </span>
                      <span className="order-customer-divider">·</span>
                      <span className="order-info-chip">
                        <Calendar size={13}/>
                        <span>{order.created_at ? order.created_at.slice(0, 10) : ''}</span>
                      </span>
                    </div>

                    {/* 3. Products */}
                    <div className="order-products-section">
                      <div className="order-section-title">
                        <Package size={13}/> Products ({order.items.length})
                      </div>
                      <div className="order-products-table">
                        {order.items.map(item => (
                          <div className="order-product-row" key={item.id}>
                            <div className="order-product-main">
                              <span className="order-product-bullet">•</span>
                              <span className="order-product-title">{item.name}</span>
                            </div>
                            <div className="order-product-pricing">
                              <span className="order-product-qty">Qty: {item.quantity}</span>
                              <span className="order-product-unit">{money(item.unit_price)} each</span>
                              <span className="order-product-subtotal">{money(Number(item.unit_price) * item.quantity)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 4. Delivery Address */}
                    <div className="order-address-section">
                      <div className="order-section-title">
                        <MapPin size={13}/> Delivery address
                      </div>
                      <div className="order-address-content">
                        <span>{[order.delivery_address?.line1, order.delivery_address?.city, order.delivery_address?.postal_code, order.delivery_address?.country].filter(Boolean).join(', ')}</span>
                      </div>
                    </div>

                    {/* 5. Footer */}
                    <div className="order-footer-bar">
                      <div className="order-footer-financials">
                        <div className="order-payment-method-box">
                          <CreditCard size={14}/>
                          <span>Payment:</span>
                          <strong>{order.payment_method.toUpperCase()}</strong>
                        </div>
                        <div className="order-total-amount-box">
                          <span className="order-total-amount-label">Total:</span>
                          <span className="order-total-amount-val">{money(order.total)}</span>
                        </div>
                      </div>
                      <div className="order-footer-actions">
                        <label className="order-status-dropdown-wrap">
                          <span>Fulfilment status</span>
                          <select
                            value={order.status}
                            onChange={e => updateOrder(order.order_number, e.target.value)}
                            aria-label={`Update fulfilment status for order ${order.order_number}`}
                          >
                            <option value={order.status}>{order.status}</option>
                            {(nextOrderStatuses[order.status] || []).map(s => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </label>
                        {order.payment_method === 'cod' && order.status === 'delivered' && order.payment_status === 'pending' && (
                          <button className="btn secondary small-btn order-cod-btn" onClick={() => collectCod(order.order_number)}>
                            Confirm COD collected
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 6. Status History */}
                    <div className="order-history-drawer">
                      <span className="order-history-tag">Status history:</span>
                      {order.status_history && order.status_history.length > 0 ? (
                        <div className="order-history-chain">
                          {order.status_history.map((item, idx) => (
                            <span key={item.id || idx} className="order-history-node">
                              <span className="order-history-state">{item.to_status}</span>
                              <span className="order-history-time">({item.created_at ? item.created_at.slice(0, 10) : ''})</span>
                              {idx < order.status_history.length - 1 && <span className="order-history-arrow">→</span>}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="order-history-empty">No updates</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty icon={<ClipboardList/>} title="No orders for this store" text="Customer orders will be listed here after checkout is completed."/>
            )}
          </div>}
        </section>}
        {page==='assistant'&&<section className="page-content assistant-page"><div className="page-heading"><div><div className="eyebrow">STORE-SCOPED INTELLIGENCE</div><h1>Your business, in plain language</h1><p>Ask questions about your store. Answers must come from real data, not guesses.</p></div><span className="ai-status"><i/> {store?'Secure, store-scoped API':'Connect a store'}</span></div><div className="assistant-layout"><div className="panel chat-panel"><label className="assistant-store-select">Selected store<select aria-label="Select assistant store" value={store?.slug||''} disabled={!stores.length||chatLoading} onChange={async e=>{const selected=stores.find(s=>s.slug===e.target.value);if(selected){await loadStoreData(selected);setChat([{role:'assistant',text:`Selected ${selected.name}. Ask a question about this store's inventory.`}]);setRetryQuestion('')}}}><option value="">Select a store</option>{stores.map(s=><option key={s.id} value={s.slug}>{s.name}</option>)}</select></label><div className="chat-heading"><div className="bot-avatar"><Bot size={21}/></div><div><b>SmartStore assistant</b><small><i/> Store context: {store?.slug||'not connected'}</small></div><span className="badge green">Data-aware</span></div><div className="chat-messages">{chat.map((m,i)=><div key={i} className={`chat-message ${m.role}`}><div className="message-avatar">{m.role==='assistant'?<Sparkles size={15}/>:<Users size={15}/>}</div><div className="message-body"><p>{m.text}</p>{m.source&&<div className="source-box"><b><CheckCircle2 size={13}/> Data behind this answer</b><small>{m.source}</small></div>}</div></div>)}</div>{chatLoading&&<div className="chat-message assistant"><div className="message-avatar"><Sparkles size={15}/></div><div className="message-body"><p>Checking your store data...</p></div></div>}{retryQuestion&&<button className="text-btn" onClick={()=>sendAssistantQuestion(retryQuestion,false)}>Retry last question</button>}<div className="suggested-prompts">{['Which products are low on stock?','What is my revenue and order count?','What are my top 5 selling products this month?'].map(q=><button key={q} onClick={()=>setChatInput(q)}>{q}<ArrowRight size={13}/></button>)}</div><form className="chat-input-row" onSubmit={askAssistant}><input value={chatInput} onChange={e=>setChatInput(e.target.value)} placeholder="Ask about your store data..." aria-label="Question"/><button className="btn primary" disabled={!chatInput.trim()||chatLoading}>{chatLoading?'...':<ArrowRight size={17}/>}</button></form><div className="chat-disclaimer"><CheckCircle2 size={13}/> Read-only design. The AI endpoint enforces tenant scope on the server.</div></div><div className="assistant-side"><div className="panel"><div className="panel-heading"><div><h2>Things I can help with</h2><p>Based on connected store data</p></div><Sparkles size={18}/></div>{[['Inventory health','Low stock and items to reorder'],['Sales summary','Saved order counts and order totals from saved records'],['Product performance','Top five products from saved order line items this month'],['Weekly comparison','Current and previous week with exact date ranges']].map(([a,b])=><div className="capability-row" key={a}><span><Check size={14}/></span><div><b>{a}</b><small>{b}</small></div></div>)}</div><div className="panel safety-card"><div className="safety-icon"><ShieldIcon/></div><h3>Honest by design</h3><p>Assistant uses the selected store slug, shows data sources where available and says when the API does not contain an answer.</p><ul><li>Read-only requests</li><li>Store-scoped context</li><li>No invented sales figures</li></ul></div></div></div></section>}
      </div>
      <footer className="app-footer"><span>© 2026 SmartStore AI</span><span><i/> Built for growing businesses</span><span>Commerce workspace · v1.0</span></footer>
    </main>
    {productModal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setProductModal(false)}}><div className="modal"><div className="modal-head"><div><h2>Add a product</h2><p>Add product details to your live Django catalogue.</p></div><button className="icon-btn" onClick={()=>setProductModal(false)}><X size={18}/></button></div><div className="form-grid"><Field label="Product name *"><input value={newProduct.name} onChange={e=>setNewProduct({...newProduct,name:e.target.value})} placeholder="Product name"/></Field><Field label="SKU *"><input value={newProduct.sku} onChange={e=>setNewProduct({...newProduct,sku:e.target.value})} placeholder="e.g. PROD-001"/></Field><Field label="Price (₹) *"><input type="number" min="0" step="0.01" value={newProduct.price} onChange={e=>setNewProduct({...newProduct,price:e.target.value})} placeholder="0.00"/></Field><Field label="Stock *"><input type="number" min="0" value={newProduct.stock} onChange={e=>setNewProduct({...newProduct,stock:e.target.value})} placeholder="0"/></Field><Field label="Category"><select value={newProduct.category} onChange={e=>setNewProduct({...newProduct,category:e.target.value})}><option value="">Uncategorised</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></Field><Field label="Image URL"><input value={newProduct.image_url} onChange={e=>setNewProduct({...newProduct,image_url:e.target.value})} placeholder="https://..."/></Field><div className="field full-field"><label>Description</label><textarea value={newProduct.description} onChange={e=>setNewProduct({...newProduct,description:e.target.value})} placeholder="Short product description"/></div></div><div className="modal-actions"><button className="btn ghost" onClick={()=>setProductModal(false)}>Cancel</button><button className="btn primary" onClick={createOneProduct} disabled={loading}>Save product <Check size={15}/></button></div></div></div>}
    {toast&&<div className="toast"><CheckCircle2 size={16}/>{toast}</div>}
  </div>
}
function AuthScreen({ onAuthenticated }: { onAuthenticated: (email: string) => void }) {
  const [registerMode, setRegisterMode] = useState(false)
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      if (registerMode) {
        if (username.trim().length < 2) {
          setError('Enter a username of at least 2 characters.')
          setLoading(false)
          return
        }
        if (password.length < 8) {
          setError('Password must be at least 8 characters.')
          setLoading(false)
          return
        }
        await api.register(username.trim(), email.trim(), password)
      }
      const data = await api.login(email.trim(), password)
      if (data?.access) {
        onAuthenticated(email.trim())
      } else {
        setError('Authentication failed. Please verify your credentials.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-backdrop login-backdrop" style={{ position: 'fixed', inset: 0 }}>
      <form className="modal login-modal" onSubmit={handleSubmit}>
        <div className="login-brand">
          <div className="brand-icon"><Leaf size={24}/></div>
          <span>smartstore<span>.ai</span></span>
        </div>
        {error && <div className="alert error" role="alert">{error}</div>}
        <div className="login-heading">
          <h2>{registerMode ? 'Create your account' : 'Welcome back'}</h2>
          <p>{registerMode ? 'Register a SmartStore workspace account.' : 'Sign in to access your store workspace.'}</p>
        </div>
        {registerMode && (
          <Field label="Username">
            <input
              required
              minLength={2}
              value={username}
              onChange={e => setUsername(e.target.value)}
              autoComplete="username"
              placeholder="Your username"
            />
          </Field>
        )}
        <Field label="Email address">
          <input
            required
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="owner@store.com"
            autoComplete="email"
          />
        </Field>
        <Field label="Password">
          <input
            required
            minLength={registerMode ? 8 : 1}
            autoComplete={registerMode ? 'new-password' : 'current-password'}
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Your password"
          />
        </Field>
        <button className="btn primary full" disabled={loading} type="submit">
          {loading ? 'Connecting…' : registerMode ? 'Create account' : 'Sign in to workspace'}{' '}
          <ArrowRight size={16}/>
        </button>
        <p className="login-help">
          Protected with JWT authentication and rate limiting.
        </p>
        <button
          type="button"
          className="text-btn centered"
          onClick={() => { setRegisterMode(!registerMode); setError('') }}
        >
          {registerMode ? 'Already registered? Sign in' : 'New user? Create an account'}
        </button>
      </form>
    </div>
  )
}

function App(){
  const [pathname,setPathname]=useState(()=>window.location.pathname)
  const [authenticated,setAuthenticated]=useState(hasToken())
  const [userEmail,setUserEmail]=useState('')

  useEffect(()=>{
    const onPop=()=>setPathname(window.location.pathname)
    const onSync=()=>setAuthenticated(hasToken())
    window.addEventListener('popstate',onPop)
    window.addEventListener('storage',onSync)
    window.addEventListener('smartstore:auth-expired',onSync)
    return()=>{
      window.removeEventListener('popstate',onPop)
      window.removeEventListener('storage',onSync)
      window.removeEventListener('smartstore:auth-expired',onSync)
    }
  },[])

  if(/^\/store(?:\/|$)/i.test(pathname)){
    let slug=''
    try{slug=decodeURIComponent(pathname.split('/')[2]||'')}catch{slug='__invalid_store_slug__'}
    return <PublicStorefront slug={slug}/>
  }

  if(!authenticated){
    return <AuthScreen onAuthenticated={(email)=>{setUserEmail(email);setAuthenticated(true)}}/>
  }

  return <WorkspaceApp onSignOut={()=>{logout();setAuthenticated(false)}} initialEmail={userEmail}/>
}
function Metric({icon,label,value,change,tone}:{icon:React.ReactNode;label:string;value:string;change:string;tone:string}){return <div className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-change">{change}</div></div>}
function Field({label,children}:{label:string;children:React.ReactNode}){return <div className="field"><label>{label}</label>{children}</div>}
function QuickAction({icon,title,detail,onClick}:{icon:React.ReactNode;title:string;detail:string;onClick:()=>void}){return <button className="quick-action" onClick={onClick}><span className="quick-action-icon">{icon}</span><span><b>{title}</b><small>{detail}</small></span><ArrowRight size={15}/></button>}
function Empty({icon,title,text}:{icon:React.ReactNode;title:string;text:string}){return <div className="empty-state"><div>{icon}</div><b>{title}</b><p>{text}</p></div>}
function AlertIcon(){return <Activity/>}
function ShieldIcon(){return <CheckCircle2 size={22}/>}
export default App

