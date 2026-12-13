import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowDownToLine, ArrowLeft, ArrowRight, Bot, Calendar, Check, CheckCircle2,
  ClipboardList, CloudUpload, Copy, CreditCard, ExternalLink, FileSpreadsheet,
  Globe, LayoutDashboard, Leaf, LogOut, MapPin, Menu, Package, Phone, Plus, Search,
  Share2, ShoppingBag, Sparkles, Store as StoreIcon, Tag, Trash2, TrendingUp,
  Upload, User, Users, X
} from 'lucide-react'
import { api, hasToken, logout, type Analytics, type Category, type Order, type Product, type Store } from './api'
import vacLogo from './assets/vac-logo.jpg'
import PublicStorefront from './PublicStorefront'

type Page = 'overview' | 'mystore' | 'assistant'
type MyStoreMode = 'list' | 'wizard' | 'detail'
type MyStoreTab = 'products' | 'orders' | 'theme'
type OrdersTab = 'store' | 'customer'
type ImportResult = Awaited<ReturnType<typeof api.importProducts>>

const themeOptions = [
  { id: 'modern-clean', name: 'Modern Fresh', desc: 'Bright, airy and versatile', color: '#18794e', bg: '#effaf3' },
  { id: 'premium-dark', name: 'Forest Luxe', desc: 'Deep green with premium contrast', color: '#123b2a', bg: '#e9f4ed' },
  { id: 'fresh-grocery', name: 'Market Garden', desc: 'Natural, friendly and organic', color: '#4d8d38', bg: '#f3fae9' },
  { id: 'elegant-boutique', name: 'Botanical Boutique', desc: 'Soft sage with editorial spacing', color: '#758b65', bg: '#f4f4ed' },
]

const importTargetFields: { key: string; label: string; required?: boolean }[] = [
  { key: 'name', label: 'Product name', required: true },
  { key: 'price', label: 'Price', required: true },
  { key: 'stock', label: 'Stock', required: true },
  { key: 'category', label: 'Category' },
  { key: 'sku', label: 'SKU' },
  { key: 'description', label: 'Description' },
  { key: 'image_url', label: 'Image URL' },
]

const money = (n: string | number) =>
  `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function readCountry(store: Store | null | undefined): string {
  if (!store || typeof store.business_info !== 'object' || !store.business_info) return 'India'
  const address = (store.business_info as Record<string, unknown>).address
  if (address && typeof address === 'object') {
    const country = (address as Record<string, unknown>).country
    if (typeof country === 'string' && country.trim()) return country
  }
  return 'India'
}

interface FlexibleImportPanelProps {
  store: Store
  loading: boolean
  error: string
  file: File | null
  fileName: string
  preview: ImportResult | null
  columnMapping: Record<string, string>
  createMissingCategories: boolean
  onSelectFile: (file: File) => void
  onChangeMapping: (field: string, header: string) => void
  onToggleMissingCategories: (checked: boolean) => void
  onConfirmImport: () => void
  onCancel: () => void
  onDownloadCsvTemplate: () => void
  onDownloadExcelTemplate: () => void
  confirmButtonLabel?: string
  hideConfirmButton?: boolean
}

function FlexibleImportPanel({
  loading,
  error,
  file,
  fileName,
  preview,
  columnMapping,
  createMissingCategories,
  onSelectFile,
  onChangeMapping,
  onToggleMissingCategories,
  onConfirmImport,
  onCancel,
  onDownloadCsvTemplate,
  onDownloadExcelTemplate,
  confirmButtonLabel,
  hideConfirmButton = false,
}: FlexibleImportPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const headers = preview?.headers || []
  const missingCategories = preview?.missing_categories || []

  return (
    <div className="panel import-csv-panel">
      <div className="panel-heading">
        <div>
          <h2>Upload CSV or Excel</h2>
          <p>Upload any product sheet. Columns match automatically and you can adjust them before saving.</p>
        </div>
        <FileSpreadsheet size={19} />
      </div>

      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        hidden
        onChange={e => {
          const picked = e.currentTarget.files?.[0]
          if (picked) onSelectFile(picked)
          e.currentTarget.value = ''
        }}
      />

      <div
        className={`csv-dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => {
          e.preventDefault()
          setDragging(false)
          const dropped = e.dataTransfer.files?.[0]
          if (dropped) onSelectFile(dropped)
        }}
      >
        <CloudUpload size={25} />
        <b>{fileName ? `Selected: ${fileName}` : 'Drop a CSV or Excel (.xlsx) file here'}</b>
        <span>Any column layout accepted (up to 10 MB)</span>
        <button className="btn secondary" type="button" onClick={() => inputRef.current?.click()}>
          Choose CSV or Excel file
        </button>
        <small>Required fields: Product name, Price, Stock. Optional: Category, SKU, Description, Image URL.</small>
      </div>

      <div className="csv-import-help">
        <span>Need a sample sheet? Download a template and fill in your products.</span>
        <div className="button-row">
          <button type="button" className="text-btn" onClick={onDownloadCsvTemplate}>
            <ArrowDownToLine size={15} /> CSV template
          </button>
          <button type="button" className="text-btn" onClick={onDownloadExcelTemplate}>
            <ArrowDownToLine size={15} /> Excel template
          </button>
        </div>
      </div>

      {error && <div className="alert error" role="alert">{error}</div>}
      {loading && fileName && <div className="import-loading" role="status">Checking {fileName}…</div>}

      {preview && (
        <>
          {headers.length > 0 && (
            <div style={{ marginTop: '14px' }}>
              <div className="import-preview-heading">
                <div>
                  <b>Match your columns</b>
                  <small>We matched columns automatically. Change any dropdown if a column belongs elsewhere.</small>
                </div>
              </div>
              <div className="mapping-grid">
                {importTargetFields.map(field => (
                  <div className="mapping-item" key={field.key}>
                    <label htmlFor={`map-${field.key}`}>
                      {field.label}{field.required ? ' *' : ''}
                    </label>
                    <select
                      id={`map-${field.key}`}
                      disabled={loading || !file}
                      value={columnMapping[field.key] || ''}
                      onChange={e => onChangeMapping(field.key, e.target.value)}
                    >
                      <option value="">— Not mapped —</option>
                      {headers.map(h => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {missingCategories.length > 0 && (
            <div className="missing-cat-box">
              <b>Missing categories found: {missingCategories.join(', ')}</b>
              <label>
                <input
                  type="checkbox"
                  disabled={loading}
                  checked={createMissingCategories}
                  onChange={e => onToggleMissingCategories(e.target.checked)}
                />
                <span>Create these missing categories automatically when I confirm</span>
              </label>
            </div>
          )}

          <div className="import-preview-heading" style={{ marginTop: '14px' }}>
            <div>
              <b>{fileName || 'Import preview'}</b>
              <small>Showing {preview.preview.length} valid preview row(s)</small>
            </div>
            <div className="import-counts">
              <span className="valid-count">{preview.valid_rows} valid</span>
              <span className={preview.failed_rows ? 'invalid-count' : 'valid-count'}>
                {preview.failed_rows} need attention
              </span>
            </div>
          </div>

          {preview.preview.length > 0 && (
            <div className="table-scroll csv-preview-table">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>SKU</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.map((row, i) => (
                    <tr key={`${row.name}-${i}`}>
                      <td>{row.name}</td>
                      <td>{row.sku || '—'}</td>
                      <td>{row.category_name}</td>
                      <td>{row.price}</td>
                      <td>{row.stock}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {preview.errors.length > 0 && (
            <div className="csv-errors" aria-live="polite">
              <b>Rows to fix</b>
              {preview.errors.map((item, i) => (
                <div key={`${item.row}-${i}`}>
                  <strong>Row {item.row}{item.sku ? ` · SKU ${item.sku}` : ''}:</strong> {item.errors.join('; ')}
                </div>
              ))}
            </div>
          )}

          {preview.successful_rows > 0 && (
            <div className="alert success">
              Saved {preview.successful_rows} product(s) to this store.
            </div>
          )}

          {!hideConfirmButton && (
            <div className="import-actions">
              {preview.successful_rows > 0 ? (
                <>
                  <button type="button" className="btn ghost" onClick={onCancel}>Done</button>
                  <button type="button" className="btn secondary" onClick={() => { onCancel(); inputRef.current?.click() }}>
                    Upload another file
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn ghost" onClick={onCancel}>Clear file</button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={loading || !file || preview.valid_rows === 0}
                    onClick={onConfirmImport}
                  >
                    {loading ? 'Importing…' : (confirmButtonLabel || `Confirm import (${preview.valid_rows} valid)`)}
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function WorkspaceApp({ onSignOut, initialEmail }: { onSignOut: () => void; initialEmail?: string }) {
  const [page, setPage] = useState<Page>('overview')
  const [myStoreMode, setMyStoreMode] = useState<MyStoreMode>('list')
  const [myStoreTab, setMyStoreTab] = useState<MyStoreTab>('products')
  const [ordersTab, setOrdersTab] = useState<OrdersTab>('store')
  const [mobileNav, setMobileNav] = useState(false)

  const [store, setStore] = useState<Store | null>(null)
  const [stores, setStores] = useState<Store[]>([])
  const [storeAnalyticsMap, setStoreAnalyticsMap] = useState<Record<number, Analytics>>({})

  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [myOrders, setMyOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [userEmail, setUserEmail] = useState(initialEmail || '')
  const [accountOpen, setAccountOpen] = useState(false)

  // Wizard state (Create store with Back & Next on every step, preserving entered data)
  const [wizardStep, setWizardStep] = useState<number>(0)
  const [wizardStore, setWizardStore] = useState<Store | null>(null)
  const [wizardForm, setWizardForm] = useState({ name: '', phone: '', country: 'India' })
  const [wizardLogoFile, setWizardLogoFile] = useState<File | null>(null)
  const [wizardLogoPreview, setWizardLogoPreview] = useState('')
  const [wizardLogoDirty, setWizardLogoDirty] = useState(false)
  const [wizardImportFile, setWizardImportFile] = useState<File | null>(null)
  const [wizardImportName, setWizardImportName] = useState('')
  const [wizardImportPreview, setWizardImportPreview] = useState<ImportResult | null>(null)
  const [wizardMapping, setWizardMapping] = useState<Record<string, string>>({})
  const [wizardCreateMissingCats, setWizardCreateMissingCats] = useState(true)
  const [wizardCommittedCount, setWizardCommittedCount] = useState(0)
  const [wizardPreviewQuery, setWizardPreviewQuery] = useState('')

  // My Store Detail theme & import state
  const [selectedTheme, setSelectedTheme] = useState('modern-clean')
  const [themeColor, setThemeColor] = useState('#18794e')
  const [themeBg, setThemeBg] = useState('#effaf3')
  const [themeFont, setThemeFont] = useState('Inter, sans-serif')
  const [themeLayout, setThemeLayout] = useState('grid')
  const [themeSections, setThemeSections] = useState<string[]>(['hero', 'categories', 'products', 'contact'])
  const [productSearch, setProductSearch] = useState('')
  const [newProduct, setNewProduct] = useState({ name: '', sku: '', description: '', price: '', stock: '', category: '', image_url: '' })
  const [productModal, setProductModal] = useState(false)
  const [detailImportFile, setDetailImportFile] = useState<File | null>(null)
  const [detailImportName, setDetailImportName] = useState('')
  const [detailImportPreview, setDetailImportPreview] = useState<ImportResult | null>(null)
  const [detailMapping, setDetailMapping] = useState<Record<string, string>>({})
  const [detailCreateMissingCats, setDetailCreateMissingCats] = useState(true)
  const [publicStoreData, setPublicStoreData] = useState<any>(null)
  const [storefrontQuery, setStorefrontQuery] = useState('')

  // AI Assistant state
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [retryQuestion, setRetryQuestion] = useState('')
  const [chat, setChat] = useState<{ role: 'assistant' | 'user'; text: string; source?: string }[]>([
    { role: 'assistant', text: 'Select a store and ask about products, stock levels, categories, or saved order performance.' },
  ])

  const notify = (s: string) => { setToast(s); window.setTimeout(() => setToast(''), 3000) }
  const clearWorkspaceData = () => {
    setStore(null)
    setStores([])
    setStoreAnalyticsMap({})
    setProducts([])
    setCategories([])
    setOrders([])
    setMyOrders([])
    setUserEmail('')
  }
  const signOut = () => { logout(); clearWorkspaceData(); onSignOut() }

  const run = async <T,>(fn: () => Promise<T>, success?: string): Promise<T | null> => {
    setLoading(true)
    setError('')
    try {
      const result = await fn()
      if (success) notify(success)
      return result
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      return null
    } finally {
      setLoading(false)
    }
  }

  const refreshOverviewAnalytics = async (storeList: Store[]) => {
    if (!storeList.length) {
      setStoreAnalyticsMap({})
      return
    }
    const settled = await Promise.allSettled(storeList.map(s => api.analytics(s.slug)))
    const nextMap: Record<number, Analytics> = {}
    storeList.forEach((s, idx) => {
      const res = settled[idx]
      if (res.status === 'fulfilled') nextMap[s.id] = res.value
    })
    setStoreAnalyticsMap(nextMap)
  }

  const loadStoreData = async (selected: Store) => {
    setProducts([])
    setCategories([])
    setStore(selected)
    setSelectedTheme(selected.theme || 'modern-clean')
    const cfg = selected.theme_settings || {}
    setThemeColor(typeof cfg.primary_color === 'string' ? cfg.primary_color : '#18794e')
    setThemeBg(typeof cfg.background_color === 'string' ? cfg.background_color : '#effaf3')
    setThemeFont(typeof cfg.font_family === 'string' ? cfg.font_family : 'Inter, sans-serif')
    setThemeLayout(typeof cfg.layout === 'string' ? cfg.layout : 'grid')
    setThemeSections(Array.isArray(cfg.homepage_sections) ? cfg.homepage_sections as string[] : ['hero', 'categories', 'products', 'contact'])
    const results = await Promise.allSettled([
      api.products(selected.slug),
      api.categories(selected.slug),
      api.analytics(selected.slug),
      api.storeOrders(selected.slug),
    ])
    if (results[0].status === 'fulfilled') setProducts(results[0].value)
    else setError('Products could not load: ' + String(results[0].reason))
    if (results[1].status === 'fulfilled') setCategories(results[1].value)
    if (results[2].status === 'fulfilled') {
      setStoreAnalyticsMap(prev => ({ ...prev, [selected.id]: results[2].status === 'fulfilled' ? results[2].value : prev[selected.id] }))
    }
    if (results[3].status === 'fulfilled') setOrders(results[3].value)
    else setOrders([])
  }

  const refreshStores = async () => {
    const data = await api.stores()
    const list = Array.isArray(data) ? data : data.results
    setStores(list)
    await refreshOverviewAnalytics(list)
    if (list.length === 1 && !store) {
      await loadStoreData(list[0])
    }
  }

  useEffect(() => {
    const expired = () => { clearWorkspaceData(); onSignOut() }
    window.addEventListener('smartstore:auth-expired', expired)
    return () => window.removeEventListener('smartstore:auth-expired', expired)
  }, [])

  useEffect(() => {
    if (hasToken()) {
      void run(async () => {
        const me = await api.me()
        setUserEmail(me.email)
        await refreshStores()
      })
    }
  }, [])

  useEffect(() => {
    if (page === 'mystore' && myStoreMode === 'detail' && myStoreTab === 'theme' && store?.is_published) {
      api.publicStore(store.slug).then(setPublicStoreData).catch(() => setPublicStoreData(null))
    } else {
      setPublicStoreData(null)
    }
  }, [page, myStoreMode, myStoreTab, store?.slug, store?.is_published])

  useEffect(() => {
    if (page === 'mystore' && myStoreMode === 'detail' && myStoreTab === 'orders' && hasToken()) {
      api.myOrders().then(setMyOrders).catch(e => setError(e instanceof Error ? e.message : 'Could not load customer orders.'))
    }
  }, [page, myStoreMode, myStoreTab, store?.slug])

  useEffect(() => {
    return () => {
      if (wizardLogoPreview.startsWith('blob:')) URL.revokeObjectURL(wizardLogoPreview)
    }
  }, [wizardLogoPreview])

  const title = ({ overview: 'Overview', mystore: 'My Store', assistant: 'AI Assistant' } as Record<Page, string>)[page]
  const businessDescription = typeof store?.business_info === 'string'
    ? store.business_info
    : String((store?.business_info as Record<string, unknown> | undefined)?.description || '')
  const storefrontProducts: Product[] = publicStoreData?.products || products.filter(p => !p.is_demo)
  const storefrontCategories: Category[] = publicStoreData?.categories || categories
  const filteredProducts = useMemo(
    () => products.filter(p => `${p.name} ${p.sku || ''} ${p.description || ''}`.toLowerCase().includes(productSearch.toLowerCase())),
    [products, productSearch]
  )
  const nextOrderStatuses: Record<string, string[]> = {
    placed: ['confirmed', 'cancelled'],
    confirmed: ['processing', 'cancelled'],
    processing: ['shipped', 'cancelled'],
    shipped: ['delivered'],
    delivered: [],
    cancelled: [],
  }

  const activeUrlStore = (myStoreMode === 'wizard' ? wizardStore : store) || store
  const publicAppOrigin = (import.meta.env.VITE_PUBLIC_APP_URL || '').trim() || window.location.origin
  const buildPublicUrl = (s: Store) => new URL(`/store/${s.slug}`, publicAppOrigin).toString()
  const publicStoreUrl = activeUrlStore ? buildPublicUrl(activeUrlStore) : ''

  async function copyStoreUrl(target?: Store) {
    const url = target ? buildPublicUrl(target) : publicStoreUrl
    try {
      await navigator.clipboard.writeText(url)
      notify('Store URL copied')
    } catch {
      setError('Clipboard access is unavailable. Copy the store URL manually.')
    }
  }

  async function shareStoreUrl(target?: Store) {
    const targetStore = target || activeUrlStore
    const url = target ? buildPublicUrl(target) : publicStoreUrl
    try {
      if (navigator.share) await navigator.share({ title: targetStore?.name || 'Store', url })
      else await copyStoreUrl(target)
    } catch (e) {
      if (e instanceof Error && e.name !== 'AbortError') setError('Store link could not be shared.')
    }
  }

  async function downloadStoreQr(target?: Store) {
    const targetStore = target || activeUrlStore
    const url = target ? buildPublicUrl(target) : publicStoreUrl
    try {
      const image = await fetch(`https://api.qrserver.com/v1/create-qr-code/?size=512x512&format=png&data=${encodeURIComponent(url)}`)
      if (!image.ok) throw new Error()
      const blob = await image.blob()
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = `${targetStore?.slug || 'store'}-qr.png`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch {
      setError('QR download could not be reached. Check your network and retry.')
    }
  }

  function startNewStoreWizard() {
    setError('')
    setWizardStep(0)
    setWizardStore(null)
    setWizardForm({ name: '', phone: '', country: 'India' })
    setWizardLogoFile(null)
    setWizardLogoPreview('')
    setWizardLogoDirty(false)
    setWizardImportFile(null)
    setWizardImportName('')
    setWizardImportPreview(null)
    setWizardMapping({})
    setWizardCreateMissingCats(true)
    setWizardCommittedCount(0)
    setWizardPreviewQuery('')
    setPage('mystore')
    setMyStoreMode('wizard')
  }

  async function openExistingStore(target: Store, initialTab: MyStoreTab = 'products') {
    setError('')
    setPage('mystore')
    setMyStoreMode('detail')
    setMyStoreTab(initialTab)
    await loadStoreData(target)
  }

  function downloadCsvTemplate(catList: Category[] = categories) {
    const category = (catList[0]?.name || 'Sweets').replace(/"/g, '""')
    const quote = (value: string) => `"${value.replace(/"/g, '""')}"`
    const csv = [
      'name,price,stock,category,sku,description,image_url',
      `Sample Green Tea,199.00,10,${quote(category)},,Loose leaf green tea,`,
      `Sample Herbal Tea,149.00,8,${quote(category)},,Caffeine-free herbal blend,`,
    ].join('\r\n') + '\r\n'
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'smartstore-products-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function downloadExcelTemplate(targetSlug?: string) {
    const slug = targetSlug || store?.slug || wizardStore?.slug
    if (!slug) { notify('Save your store first to download its Excel template.'); return }
    const blob = await run(() => api.downloadXlsxTemplate(slug))
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'smartstore-products-template.xlsx'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // Wizard Step 1: Create or Update draft store (never duplicate on Back -> Next)
  async function handleWizardStep1Next(e: React.FormEvent) {
    e.preventDefault()
    if (wizardForm.name.trim().length < 2) {
      setError('Enter a shop name with at least 2 characters.')
      return
    }
    const baseInfo =
      wizardStore && typeof wizardStore.business_info === 'object' && wizardStore.business_info
        ? (wizardStore.business_info as Record<string, unknown>)
        : {}
    const existingAddress =
      baseInfo.address && typeof baseInfo.address === 'object'
        ? (baseInfo.address as Record<string, unknown>)
        : {}
    const payload = {
      name: wizardForm.name.trim(),
      phone: wizardForm.phone.trim(),
      business_info: {
        ...baseInfo,
        address: { ...existingAddress, country: wizardForm.country.trim() || 'India' },
      },
    }

    let saved: Store | null = null
    if (!wizardStore) {
      saved = await run(() => api.createStore(payload), 'Store draft saved')
    } else {
      saved = await run(() => api.updateStore(wizardStore.id, payload), 'Store details updated')
    }
    if (!saved) return

    if (wizardLogoDirty && wizardLogoFile) {
      const withLogo = await run(() => api.uploadStoreAssets(saved!.id, wizardLogoFile, null), 'Logo uploaded')
      if (withLogo) saved = withLogo
      setWizardLogoDirty(false)
    }

    setWizardStore(saved)
    setStore(saved)
    setStores(prev => [...prev.filter(x => x.id !== saved!.id), saved!])
    await loadStoreData(saved)
    setWizardStep(1)
  }

  // Shared preview helper for flexible CSV/Excel import
  async function runPreviewImport(
    targetStore: Store,
    file: File,
    mapping: Record<string, string> | undefined,
    createMissing: boolean,
    setPreviewState: (r: ImportResult | null) => void,
    setMappingState: (m: Record<string, string>) => void
  ) {
    const preview = await run(() =>
      api.importProducts(targetStore.slug, file, false, {
        columnMapping: mapping,
        createMissingCategories: createMissing,
      })
    )
    if (!preview) return null
    setPreviewState(preview)
    if (preview.column_mapping) setMappingState(preview.column_mapping)
    return preview
  }

  async function handleWizardSelectFile(file: File) {
    if (!wizardStore) return
    setWizardImportFile(file)
    setWizardImportName(file.name)
    setWizardImportPreview(null)
    await runPreviewImport(
      wizardStore,
      file,
      undefined,
      wizardCreateMissingCats,
      setWizardImportPreview,
      setWizardMapping
    )
  }

  async function handleWizardMappingChange(field: string, header: string) {
    if (!wizardStore || !wizardImportFile) return
    const next = { ...wizardMapping }
    if (header) next[field] = header
    else delete next[field]
    setWizardMapping(next)
    await runPreviewImport(
      wizardStore,
      wizardImportFile,
      next,
      wizardCreateMissingCats,
      setWizardImportPreview,
      setWizardMapping
    )
  }

  async function handleWizardToggleMissingCats(checked: boolean) {
    setWizardCreateMissingCats(checked)
    if (!wizardStore || !wizardImportFile) return
    await runPreviewImport(
      wizardStore,
      wizardImportFile,
      wizardMapping,
      checked,
      setWizardImportPreview,
      setWizardMapping
    )
  }

  async function handleWizardConfirmImport(): Promise<boolean> {
    if (!wizardStore || !wizardImportFile || !wizardImportPreview?.valid_rows) return false
    const result = await run(
      () =>
        api.importProducts(wizardStore.slug, wizardImportFile, true, {
          columnMapping: wizardMapping,
          createMissingCategories: wizardCreateMissingCats,
        }),
      undefined
    )
    if (!result) return false
    setWizardImportPreview(result)
    const [refreshedProducts, refreshedCats] = await Promise.all([
      api.products(wizardStore.slug),
      api.categories(wizardStore.slug),
    ])
    setProducts(refreshedProducts)
    setCategories(refreshedCats)
    if (result.successful_rows > 0) {
      setWizardCommittedCount(prev => prev + result.successful_rows)
      notify(`Imported ${result.successful_rows} product(s).`)
      return true
    }
    return false
  }

  async function handleWizardStep2Next() {
    if (!wizardStore) return
    if (wizardImportFile && wizardImportPreview?.preview_only) {
      if (!wizardImportPreview.valid_rows) {
        setError('Adjust column matching or fix the row errors so at least one product row is valid.')
        return
      }
      const imported = await handleWizardConfirmImport()
      if (!imported) return
      if (wizardImportPreview.failed_rows > 0) {
        // Still allow continuing now or review partial errors clearly
        setWizardStep(2)
        return
      }
      setWizardStep(2)
      return
    }
    const realProductsCount = products.filter(p => !p.is_demo).length
    if (wizardCommittedCount > 0 || realProductsCount > 0) {
      setWizardStep(2)
      return
    }
    setError('Upload a CSV or Excel file with at least one valid product to preview your shop.')
  }

  async function handleWizardStep3Next() {
    if (!wizardStore) return
    let updated = wizardStore
    if (selectedTheme !== wizardStore.theme) {
      const cfg = { ...(wizardStore.theme_settings || {}), primary_color: themeColor, background_color: themeBg, font_family: themeFont, layout: themeLayout, homepage_sections: themeSections }
      const savedTheme = await run(() => api.updateTheme(wizardStore.slug, selectedTheme, cfg))
      if (savedTheme) {
        updated = { ...updated, theme: selectedTheme, theme_settings: cfg }
      }
    }
    if (!updated.is_published) {
      const pub = await run(() => api.publish(updated.slug), 'Store published!')
      if (!pub?.is_published) return
      updated = { ...updated, is_published: true }
    }
    setWizardStore(updated)
    setStore(updated)
    setStores(prev => prev.map(s => (s.id === updated.id ? updated : s)))
    await refreshOverviewAnalytics(stores.map(s => (s.id === updated.id ? updated : s)))
    setWizardStep(3)
  }

  // Detail tab: flexible CSV/Excel import
  async function handleDetailSelectFile(file: File) {
    if (!store) return
    setDetailImportFile(file)
    setDetailImportName(file.name)
    setDetailImportPreview(null)
    await runPreviewImport(store, file, undefined, detailCreateMissingCats, setDetailImportPreview, setDetailMapping)
  }

  async function handleDetailMappingChange(field: string, header: string) {
    if (!store || !detailImportFile) return
    const next = { ...detailMapping }
    if (header) next[field] = header
    else delete next[field]
    setDetailMapping(next)
    await runPreviewImport(store, detailImportFile, next, detailCreateMissingCats, setDetailImportPreview, setDetailMapping)
  }

  async function handleDetailToggleMissingCats(checked: boolean) {
    setDetailCreateMissingCats(checked)
    if (!store || !detailImportFile) return
    await runPreviewImport(store, detailImportFile, detailMapping, checked, setDetailImportPreview, setDetailMapping)
  }

  async function handleDetailConfirmImport() {
    if (!store || !detailImportFile || !detailImportPreview?.valid_rows) return
    const result = await run(() =>
      api.importProducts(store.slug, detailImportFile, true, {
        columnMapping: detailMapping,
        createMissingCategories: detailCreateMissingCats,
      })
    )
    if (!result) return
    try {
      const [refreshedProducts, refreshedCats] = await Promise.all([
        api.products(store.slug),
        api.categories(store.slug),
      ])
      setProducts(refreshedProducts)
      setCategories(refreshedCats)
      setDetailImportPreview(result)
      setDetailImportFile(null)
      notify(`Imported ${result.successful_rows} product(s).`)
    } catch (e) {
      setError(`Import succeeded, but refreshing products failed: ${e instanceof Error ? e.message : 'request failed'}`)
    }
  }

  function clearDetailImport() {
    setDetailImportFile(null)
    setDetailImportName('')
    setDetailImportPreview(null)
    setDetailMapping({})
    setError('')
  }

  async function createOneProduct() {
    if (!store || !newProduct.name || !newProduct.sku || newProduct.price === '' || newProduct.stock === '') {
      setError('Name, SKU, price and stock are required.')
      return
    }
    const payload = {
      name: newProduct.name,
      sku: newProduct.sku,
      description: newProduct.description,
      price: newProduct.price,
      stock: Number(newProduct.stock),
      category: newProduct.category ? Number(newProduct.category) : null,
      image_url: newProduct.image_url,
      is_active: true,
    }
    const created = await run(() => api.createProduct(store.slug, payload), 'Product added')
    if (created) {
      setProducts(p => [created, ...p])
      setProductModal(false)
      setNewProduct({ name: '', sku: '', description: '', price: '', stock: '', category: '', image_url: '' })
    }
  }

  async function saveTheme(id = selectedTheme) {
    if (!store) return false
    const settings = {
      ...(store.theme_settings || {}),
      primary_color: themeColor,
      background_color: themeBg,
      font_family: themeFont,
      layout: themeLayout,
      homepage_sections: themeSections,
    }
    const result = await run(() => api.updateTheme(store.slug, id, settings), 'Theme saved')
    if (result) setStore({ ...store, theme: id, theme_settings: settings })
    return Boolean(result)
  }

  async function toggleHomeSection(section: string) {
    const next = themeSections.includes(section) ? themeSections.filter(x => x !== section) : [...themeSections, section]
    setThemeSections(next)
    if (!store) return
    const settings = {
      ...(store.theme_settings || {}),
      primary_color: themeColor,
      background_color: themeBg,
      font_family: themeFont,
      layout: themeLayout,
      homepage_sections: next,
    }
    const saved = await run(() => api.updateTheme(store.slug, selectedTheme, settings), 'Homepage sections saved')
    if (saved) setStore({ ...store, theme_settings: settings })
    else setThemeSections(themeSections)
  }

  async function publishStore() {
    if (!store) return false
    const result = await run(() => api.publish(store.slug), 'Store published')
    if (result?.is_published) {
      const updated = { ...store, is_published: true }
      setStore(updated)
      setStores(old => old.map(s => (s.id === updated.id ? updated : s)))
      return true
    }
    return false
  }

  async function saveProductEdit(p: Product, field: 'stock' | 'price', value: string) {
    if (!store) return
    const updated = await run(
      () => api.updateProduct(store.slug, p.id, { [field]: field === 'stock' ? Number(value) : value }),
      'Product updated'
    )
    if (updated) setProducts(old => old.map(x => (x.id === updated.id ? updated : x)))
  }

  async function deleteProduct(p: Product) {
    if (!store || !window.confirm(`Delete ${p.name}?`)) return
    const result = await run(() => api.deleteProduct(store.slug, p.id), 'Product deleted')
    if (result !== null) setProducts(old => old.filter(x => x.id !== p.id))
  }

  async function updateOrder(orderNumber: string, nextStatus: string) {
    if (!store) return
    const updated = await run(() => api.updateOrderStatus(store.slug, orderNumber, nextStatus), 'Order status updated')
    if (updated) setOrders(current => current.map(order => (order.id === updated.id ? updated : order)))
  }

  async function collectCod(orderNumber: string) {
    if (!store) return
    const updated = await run(() => api.collectCodPayment(store.slug, orderNumber), 'COD collection recorded')
    if (updated) setOrders(current => current.map(order => (order.id === updated.id ? updated : order)))
  }

  async function cancelMyOrder(orderNumber: string) {
    const updated = await run(() => api.cancelMyOrder(orderNumber), 'Order cancelled and stock restored')
    if (updated) {
      setMyOrders(current => current.map(order => (order.id === updated.id ? updated : order)))
      setOrders(current => current.map(order => (order.id === updated.id ? updated : order)))
    }
  }

  async function sendAssistantQuestion(question: string, includeUser = true) {
    if (!store || !question.trim() || chatLoading) return
    if (includeUser) setChat(old => [...old, { role: 'user', text: question }])
    setChatLoading(true)
    setRetryQuestion('')
    try {
      const result = await api.aiChat(store.slug, question)
      const evidence = result.evidence
      const sales = evidence.sales_reports as any
      const lowStock = Array.isArray(evidence.low_stock) ? (evidence.low_stock as { name: string; stock: number }[]) : []
      const periodEvidence = (period: any) =>
        `${period.start_date} through ${period.end_date_exclusive} (exclusive): ${period.order_count} orders, order value ${period.order_value}; records ${(period.supporting_orders || []).map((o: any) => `#${o.id} ${o.status} ${o.order_value}`).join(', ') || 'none'}${period.supporting_orders_truncated ? ' (first 50 shown)' : ''}`
      const source = sales
        ? `${evidence.product_count} real products, ${Array.isArray(evidence.category_names) ? evidence.category_names.length : 0} categories, ${lowStock.length} low-stock items (${lowStock.map(p => `${p.name}: ${p.stock}`).join(', ') || 'none'}). Today: ${periodEvidence(sales.today)}. This week: ${periodEvidence(sales.this_week)}. Last week: ${periodEvidence(sales.last_week)}. This month: ${periodEvidence(sales.this_month)}. Top products this month: ${(sales.this_month.top_products || []).map((p: any) => `${p.name} (${p.units} units, ${p.order_value})`).join(', ') || 'no order line items'}. Currency ${sales.currency}; ${sales.order_value_note}`
        : `${evidence.product_count} real product records and ${lowStock.length} low-stock items.`
      setChat(old => [...old, { role: 'assistant', text: result.answer, source }])
    } catch (e) {
      setChat(old => [...old, { role: 'assistant', text: e instanceof Error ? e.message : 'Assistant request failed. Please retry.' }])
      setRetryQuestion(question)
    } finally {
      setChatLoading(false)
    }
  }

  async function askAssistant(e: React.FormEvent) {
    e.preventDefault()
    const question = chatInput.trim()
    if (!question) return
    setChatInput('')
    if (!store) {
      setChat(old => [...old, { role: 'assistant', text: 'Select a store first so I can answer questions from its data.' }])
      return
    }
    await sendAssistantQuestion(question)
  }

  const navItems: { id: Page; label: string; icon: any }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'mystore', label: 'My Store', icon: StoreIcon },
    { id: 'assistant', label: 'AI Assistant', icon: Bot },
  ]

  const baseTheme = themeOptions.find(t => t.id === selectedTheme) || themeOptions[0]
  const theme = { ...baseTheme, color: themeColor || baseTheme.color, bg: themeBg || baseTheme.bg }

  const aggregateStats = useMemo(() => {
    let totalRevenue = 0
    let totalOrders = 0
    let pendingOrders = 0
    let lowStockCount = 0
    stores.forEach(s => {
      const a = storeAnalyticsMap[s.id]
      if (a) {
        totalRevenue += Number(a.revenue || 0)
        totalOrders += Number(a.orders || 0)
        pendingOrders += Number(a.pending_orders || 0)
        lowStockCount += Number(a.low_stock?.length || 0)
      }
    })
    return { totalRevenue, totalOrders, pendingOrders, lowStockCount }
  }, [stores, storeAnalyticsMap])

  const wizardRealProducts = useMemo(() => products.filter(p => !p.is_demo), [products])
  const wizardThemeOpt = themeOptions.find(t => t.id === selectedTheme) || themeOptions[0]

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="vac-brand-block">
          <div className="vac-logo-wrap">
            <img src={vacLogo} alt="VAC Technologies" className="vac-logo-img" />
            <button className="mobile-close" type="button" onClick={() => setMobileNav(false)} aria-label="Close menu">
              <X size={18} />
            </button>
          </div>
          <span className="vac-brand-sub">Store Builder Workspace</span>
        </div>

        <nav className="nav-group owner-main-nav" aria-label="Owner navigation">
          {navItems.map(n => (
            <button
              key={n.id}
              type="button"
              className={`nav-item ${page === n.id ? 'active' : ''}`}
              onClick={() => {
                setPage(n.id)
                if (n.id === 'mystore' && myStoreMode === 'wizard' && !wizardStore && !wizardForm.name) {
                  setMyStoreMode('list')
                }
                setMobileNav(false)
                setError('')
              }}
            >
              <n.icon size={17} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="profile-row">
            <div className="profile-avatar">{(userEmail || 'S').slice(0, 1).toUpperCase()}</div>
            <div className="profile-copy">
              <b>{userEmail || 'Store owner'}</b>
              <small>Owner account</small>
            </div>
            <button className="icon-btn small" type="button" title="Sign out" aria-label="Sign out" onClick={signOut}>
              <LogOut size={15} />
            </button>
          </div>
          <div className="vac-powered" style={{ marginTop: '10px', textAlign: 'center' }}>
            Powered by VAC Technologies
          </div>
        </div>
      </aside>

      {mobileNav && <button type="button" className="nav-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-btn mobile-menu" type="button" onClick={() => setMobileNav(true)} aria-label="Open menu">
              <Menu size={20} />
            </button>
            <div className="topbar-vac-brand">
              <img src={vacLogo} alt="VAC Technologies" />
            </div>
            <div className="breadcrumbs">
              <span>Workspace</span>
              <span className="slash">/</span>
              <b>{title}</b>
            </div>
          </div>
          <div className="topbar-actions">
            <button className="btn ghost small-btn" type="button" onClick={signOut}>
              <LogOut size={15} /> Sign out
            </button>
            <button
              className="top-avatar"
              type="button"
              aria-label="Account menu"
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen(v => !v)}
            >
              {(userEmail || 'S').slice(0, 1).toUpperCase()}
            </button>
            {accountOpen && (
              <div className="panel top-popover">
                <b>{userEmail || 'Account'}</b>
                <p>Signed in owner account</p>
                <button className="btn ghost full" type="button" onClick={signOut}>
                  <LogOut size={15} /> Sign out
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="page-wrap">
          {error && (
            <div className="alert error" role="alert">
              <X size={17} />
              <span>{error}</span>
              <button type="button" onClick={() => setError('')}><X size={15} /></button>
            </div>
          )}

          {/* ===================== OVERVIEW ===================== */}
          {page === 'overview' && (
            <section className="page-content">
              <div className="page-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> OVERVIEW</div>
                  <h1>Your stores at a glance</h1>
                  <p className="subhead">
                    {stores.length
                      ? `You created ${stores.length} store${stores.length === 1 ? '' : 's'}. Review live metrics or jump into a store.`
                      : 'Create your first online store in minutes.'}
                  </p>
                </div>
                <div className="button-row">
                  <button className="btn secondary" type="button" onClick={() => void run(() => refreshStores(), 'Analytics refreshed')}>
                    Refresh
                  </button>
                  <button className="btn primary" type="button" onClick={startNewStoreWizard}>
                    <Plus size={16} /> Create store
                  </button>
                </div>
              </div>

              {stores.length === 0 ? (
                <div className="connect-banner">
                  <div className="banner-icon"><StoreIcon size={23} /></div>
                  <div>
                    <h3>No stores created yet</h3>
                    <p>Add your shop details, upload a CSV or Excel product sheet, preview, and publish your storefront.</p>
                  </div>
                  <button className="btn primary" type="button" onClick={startNewStoreWizard}>
                    Create store <ArrowRight size={16} />
                  </button>
                </div>
              ) : (
                <>
                  <div className="metric-grid">
                    <Metric icon={<StoreIcon />} label="Stores created" value={String(stores.length)} change="Total workspaces" tone="green" />
                    <Metric icon={<TrendingUp />} label="Total revenue (30d)" value={money(aggregateStats.totalRevenue)} change="Across all stores" tone="blue" />
                    <Metric icon={<ShoppingBag />} label="Total orders" value={String(aggregateStats.totalOrders)} change={`${aggregateStats.pendingOrders} pending`} tone="amber" />
                    <Metric icon={<Activity />} label="Low stock alerts" value={String(aggregateStats.lowStockCount)} change="Items needing restock" tone="red" />
                  </div>

                  <div className="overview-store-grid">
                    {stores.map(s => {
                      const a = storeAnalyticsMap[s.id]
                      return (
                        <div className="panel overview-store-card" key={s.id}>
                          <div className="overview-store-head">
                            <div className="overview-store-identity">
                              {s.logo_image || s.logo ? (
                                <img className="overview-store-logo" src={s.logo_image || s.logo} alt={s.name} />
                              ) : (
                                <div className="overview-store-logo"><StoreIcon size={20} /></div>
                              )}
                              <div>
                                <b>{s.name}</b>
                                <small>/{s.slug}</small>
                              </div>
                            </div>
                            <span className={`status-pill ${s.is_published ? 'active' : 'inactive'}`}>
                              {s.is_published ? 'Published' : 'Draft'}
                            </span>
                          </div>

                          <div className="overview-kpi-mini">
                            <div className="overview-kpi-cell">
                              <small>Revenue (30d)</small>
                              <b>{a ? money(a.revenue) : '—'}</b>
                            </div>
                            <div className="overview-kpi-cell">
                              <small>Orders</small>
                              <b>{a ? `${a.orders} (${a.pending_orders} pending)` : '—'}</b>
                            </div>
                            <div className="overview-kpi-cell">
                              <small>Low stock</small>
                              <b>{a ? `${a.low_stock?.length ?? 0} item(s)` : '—'}</b>
                            </div>
                            <div className="overview-kpi-cell">
                              <small>Country</small>
                              <b>{readCountry(s)}</b>
                            </div>
                          </div>

                          <div className="button-row">
                            <button className="btn primary" type="button" onClick={() => void openExistingStore(s)}>
                              Open store <ArrowRight size={15} />
                            </button>
                            {s.is_published && (
                              <button
                                className="btn secondary"
                                type="button"
                                onClick={() => window.open(buildPublicUrl(s), '_blank', 'noopener,noreferrer')}
                              >
                                <ExternalLink size={15} /> Visit
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </section>
          )}

          {/* ===================== MY STORE: LIST ===================== */}
          {page === 'mystore' && myStoreMode === 'list' && (
            <section className="page-content">
              <div className="page-heading">
                <div>
                  <div className="eyebrow">STORE MANAGEMENT</div>
                  <h1>My Store</h1>
                  <p>Create a new store or open an existing store to manage products, orders, and publishing.</p>
                </div>
                <div className="button-row">
                  {wizardForm.name.trim() && (
                    <button className="btn secondary" type="button" onClick={() => setMyStoreMode('wizard')}>
                      Resume setup ({wizardForm.name.trim()})
                    </button>
                  )}
                  <button className="btn primary" type="button" onClick={startNewStoreWizard}>
                    <Plus size={16} /> Create new store
                  </button>
                </div>
              </div>

              {stores.length === 0 ? (
                <div className="panel">
                  <Empty icon={<StoreIcon />} title="No stores yet" text="Create your first store, upload products via CSV or Excel, preview, and publish." />
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: '12px' }}>
                    <button className="btn primary" type="button" onClick={startNewStoreWizard}>
                      <Plus size={16} /> Create new store
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mystore-cards-grid">
                  {stores.map(s => (
                    <div className="panel mystore-card" key={s.id}>
                      <div className="overview-store-head">
                        <div className="overview-store-identity">
                          {s.logo_image || s.logo ? (
                            <img className="overview-store-logo" src={s.logo_image || s.logo} alt={s.name} />
                          ) : (
                            <div className="overview-store-logo"><StoreIcon size={20} /></div>
                          )}
                          <div>
                            <b>{s.name}</b>
                            <small>/{s.slug} · {readCountry(s)}</small>
                          </div>
                        </div>
                        <span className={`status-pill ${s.is_published ? 'active' : 'inactive'}`}>
                          {s.is_published ? 'Published' : 'Draft'}
                        </span>
                      </div>

                      <div className="button-row">
                        <button className="btn primary" type="button" onClick={() => void openExistingStore(s, 'products')}>
                          Open <ArrowRight size={15} />
                        </button>
                        <button className="btn secondary" type="button" onClick={() => void openExistingStore(s, 'orders')}>
                          Orders
                        </button>
                        {s.is_published && (
                          <button
                            className="btn secondary"
                            type="button"
                            onClick={() => window.open(buildPublicUrl(s), '_blank', 'noopener,noreferrer')}
                          >
                            <ExternalLink size={15} /> Visit
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ===================== MY STORE: 4-STEP CREATE WIZARD ===================== */}
          {page === 'mystore' && myStoreMode === 'wizard' && (
            <section className="page-content narrow-page">
              <div className="page-heading">
                <div>
                  <div className="eyebrow">CREATE STORE</div>
                  <h1>{wizardStore ? wizardStore.name : 'Set up your store'}</h1>
                  <p>Follow the 4 steps below. Use Back and Next at any time without losing entered data.</p>
                </div>
                <span className="step-count">STEP {wizardStep + 1} OF 4</span>
              </div>

              <div className="wizard-steps">
                {['Shop details', 'Upload CSV / Excel', 'Preview shop', 'Publish link'].map((label, idx) => (
                  <div
                    key={label}
                    className={`wizard-step ${wizardStep === idx ? 'current' : wizardStep > idx ? 'complete' : ''}`}
                  >
                    <span>{wizardStep > idx ? <Check size={14} /> : idx + 1}</span>
                    <small>{label}</small>
                  </div>
                ))}
              </div>

              <div className="panel wizard-panel">
                {wizardStep === 0 && (
                  <form onSubmit={handleWizardStep1Next}>
                    <div className="section-title">
                      <h2>1. Shop details</h2>
                      <p>Enter your shop name, contact number, country, and optional logo.</p>
                    </div>
                    <div className="form-grid">
                      <Field label="Shop name *">
                        <input
                          required
                          minLength={2}
                          value={wizardForm.name}
                          onChange={e => setWizardForm({ ...wizardForm, name: e.target.value })}
                          placeholder="e.g. Temple Sweet Store"
                        />
                      </Field>
                      <Field label="Phone number">
                        <input
                          value={wizardForm.phone}
                          onChange={e => setWizardForm({ ...wizardForm, phone: e.target.value })}
                          placeholder="+91 98765 43210"
                        />
                      </Field>
                      <Field label="Country">
                        <input
                          value={wizardForm.country}
                          onChange={e => setWizardForm({ ...wizardForm, country: e.target.value })}
                          placeholder="India"
                        />
                      </Field>
                      <Field label="Shop logo">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={e => {
                            const f = e.currentTarget.files?.[0] || null
                            setWizardLogoFile(f)
                            setWizardLogoDirty(Boolean(f))
                            if (f) setWizardLogoPreview(URL.createObjectURL(f))
                          }}
                        />
                        {(wizardLogoPreview || wizardStore?.logo_image || wizardStore?.logo) && (
                          <div className="logo-upload-preview">
                            <img src={wizardLogoPreview || wizardStore?.logo_image || wizardStore?.logo} alt="Logo preview" />
                            <small>{wizardLogoFile ? wizardLogoFile.name : 'Current store logo'}</small>
                          </div>
                        )}
                      </Field>
                    </div>
                    <div className="wizard-footer">
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => {
                          setError('')
                          if (stores.length === 0) setPage('overview')
                          else setMyStoreMode('list')
                        }}
                      >
                        <ArrowLeft size={15} /> Back
                      </button>
                      <button className="btn primary" type="submit" disabled={loading}>
                        {loading ? 'Saving…' : 'Next'} <ArrowRight size={15} />
                      </button>
                    </div>
                  </form>
                )}

                {wizardStep === 1 && wizardStore && (
                  <>
                    <div className="section-title">
                      <h2>2. Upload product CSV or Excel</h2>
                      <p>Upload your catalog spreadsheet. Adjust matched columns or confirm new categories before saving.</p>
                    </div>

                    <FlexibleImportPanel
                      store={wizardStore}
                      loading={loading}
                      error=""
                      file={wizardImportFile}
                      fileName={wizardImportName}
                      preview={wizardImportPreview}
                      columnMapping={wizardMapping}
                      createMissingCategories={wizardCreateMissingCats}
                      onSelectFile={handleWizardSelectFile}
                      onChangeMapping={handleWizardMappingChange}
                      onToggleMissingCategories={handleWizardToggleMissingCats}
                      onConfirmImport={() => void handleWizardConfirmImport()}
                      onCancel={() => {
                        setWizardImportFile(null)
                        setWizardImportName('')
                        setWizardImportPreview(null)
                        setWizardMapping({})
                        setError('')
                      }}
                      onDownloadCsvTemplate={() => downloadCsvTemplate(categories)}
                      onDownloadExcelTemplate={() => void downloadExcelTemplate(wizardStore.slug)}
                      confirmButtonLabel="Save products now"
                    />

                    <div className="wizard-footer" style={{ marginTop: '16px' }}>
                      <button type="button" className="btn ghost" onClick={() => setWizardStep(0)}>
                        <ArrowLeft size={15} /> Back
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        disabled={loading}
                        onClick={() => void handleWizardStep2Next()}
                      >
                        {loading ? 'Saving…' : 'Next'} <ArrowRight size={15} />
                      </button>
                    </div>
                  </>
                )}

                {wizardStep === 2 && wizardStore && (
                  <>
                    <div className="section-title">
                      <h2>3. Preview your shop</h2>
                      <p>Review how customers will see your logo, categories, and imported products.</p>
                    </div>

                    <div className="theme-grid" style={{ marginBottom: '14px' }}>
                      {themeOptions.map(t => (
                        <button
                          type="button"
                          key={t.id}
                          className={`theme-card ${selectedTheme === t.id ? 'selected' : ''}`}
                          onClick={() => { setSelectedTheme(t.id); setThemeColor(t.color); setThemeBg(t.bg) }}
                        >
                          <div className="theme-card-copy">
                            <div><b>{t.name}</b><small>{t.desc}</small></div>
                            {selectedTheme === t.id && <CheckCircle2 size={18} />}
                          </div>
                        </button>
                      ))}
                    </div>

                    <div
                      className={`storefront-shell theme-${selectedTheme} layout-${themeLayout}`}
                      style={{ '--shop-accent': wizardThemeOpt.color, '--shop-bg': wizardThemeOpt.bg, fontFamily: themeFont } as React.CSSProperties}
                    >
                      <div className="shop-top">
                        <div className="shop-logo">
                          {(wizardLogoPreview || wizardStore.logo_image || wizardStore.logo) ? (
                            <img src={wizardLogoPreview || wizardStore.logo_image || wizardStore.logo} alt={wizardStore.name} />
                          ) : (
                            <Leaf size={19} />
                          )}
                          <b>{wizardStore.name}</b>
                        </div>
                        <div className="shop-links">
                          <span>{readCountry(wizardStore)}</span>
                          {wizardStore.phone && <span>{wizardStore.phone}</span>}
                        </div>
                      </div>

                      <div className="shop-hero">
                        <div>
                          <span className="badge green">PREVIEW STOREFRONT</span>
                          <h2>{wizardStore.name}</h2>
                          <p>Browse {wizardRealProducts.length} product(s) ready for customers.</p>
                        </div>
                        <div className="shop-hero-art">
                          <div className="art-circle"><Leaf size={50} /></div>
                          <div className="art-card"><ShoppingBag size={24} /><b>{wizardRealProducts.length} items</b><small>Ready to launch</small></div>
                        </div>
                      </div>

                      {categories.length > 0 && (
                        <div className="shop-category-row">
                          <button type="button" onClick={() => setWizardPreviewQuery('')}>All</button>
                          {categories.map(c => (
                            <button type="button" key={c.id} onClick={() => setWizardPreviewQuery(c.name)}>
                              {c.name} <ArrowRight size={13} />
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="shop-products-head">
                        <div><span className="eyebrow">CATALOGUE</span><h2>Products</h2></div>
                        <div className="search-box">
                          <Search size={15} />
                          <input value={wizardPreviewQuery} onChange={e => setWizardPreviewQuery(e.target.value)} placeholder="Search preview" />
                        </div>
                      </div>

                      <div className="shop-product-grid">
                        {wizardRealProducts
                          .filter(p => `${p.name} ${categories.find(c => c.id === p.category)?.name || ''}`.toLowerCase().includes(wizardPreviewQuery.toLowerCase()))
                          .map(p => (
                            <div className="shop-product-card" key={p.id}>
                              <div className="shop-product-img">
                                {p.image_url ? <img src={p.image_url} alt={p.name} /> : <ShoppingBag size={30} />}
                                <span>{p.stock > 0 ? 'IN STOCK' : 'OUT OF STOCK'}</span>
                              </div>
                              <div className="shop-product-info">
                                <small>{categories.find(c => c.id === p.category)?.name || 'Essentials'}</small>
                                <h3>{p.name}</h3>
                                <p>{p.description}</p>
                                <div><b>{money(p.price)}</b></div>
                              </div>
                            </div>
                          ))}
                      </div>
                      {wizardRealProducts.length === 0 && (
                        <Empty icon={<ShoppingBag />} title="No products yet" text="Go back to Step 2 and upload a CSV or Excel sheet." />
                      )}
                    </div>

                    <div className="wizard-footer" style={{ marginTop: '16px' }}>
                      <button type="button" className="btn ghost" onClick={() => setWizardStep(1)}>
                        <ArrowLeft size={15} /> Back
                      </button>
                      <button type="button" className="btn primary" disabled={loading} onClick={() => void handleWizardStep3Next()}>
                        {loading ? 'Publishing…' : (wizardStore.is_published ? 'Next: Live link' : 'Publish & Next')} <Globe size={15} />
                      </button>
                    </div>
                  </>
                )}

                {wizardStep === 3 && wizardStore && (
                  <>
                    <div className="section-title">
                      <h2>4. Your store is published!</h2>
                      <p>Share this link with customers so they can browse and place orders.</p>
                    </div>

                    <div className="publish-hero-card">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <CheckCircle2 size={22} color="#18794e" />
                        <b>{wizardStore.name} is live</b>
                      </div>
                      <code className="public-url-value">{buildPublicUrl(wizardStore)}</code>
                      <div className="button-row">
                        <button type="button" className="btn primary" onClick={() => void copyStoreUrl(wizardStore)}>
                          <Copy size={15} /> Copy
                        </button>
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => window.open(buildPublicUrl(wizardStore), '_blank', 'noopener,noreferrer')}
                        >
                          <ExternalLink size={15} /> Visit
                        </button>
                        <button type="button" className="btn secondary" onClick={() => void shareStoreUrl(wizardStore)}>
                          <Share2 size={15} /> Share
                        </button>
                        <button type="button" className="btn secondary" onClick={() => void downloadStoreQr(wizardStore)}>
                          QR Code
                        </button>
                      </div>
                    </div>

                    <div className="wizard-footer" style={{ marginTop: '16px' }}>
                      <button type="button" className="btn ghost" onClick={() => setWizardStep(2)}>
                        <ArrowLeft size={15} /> Back
                      </button>
                      <button type="button" className="btn primary" onClick={() => void openExistingStore(wizardStore, 'products')}>
                        Manage store <ArrowRight size={15} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </section>
          )}

          {/* ===================== MY STORE: DETAIL ===================== */}
          {page === 'mystore' && myStoreMode === 'detail' && store && (
            <section className="page-content">
              <div className="mystore-open-bar">
                <div className="mystore-open-title">
                  <button className="btn ghost small-btn" type="button" onClick={() => setMyStoreMode('list')}>
                    <ArrowLeft size={15} /> All stores
                  </button>
                  <div>
                    <h1 style={{ margin: 0, fontSize: '22px' }}>{store.name}</h1>
                    <small className="muted">/{store.slug} · {readCountry(store)}</small>
                  </div>
                  <span className={`status-pill ${store.is_published ? 'active' : 'inactive'}`}>
                    {store.is_published ? 'Published' : 'Draft'}
                  </span>
                </div>
                <div className="button-row">
                  <button className="btn secondary" type="button" onClick={() => void copyStoreUrl(store)}>
                    <Copy size={15} /> Copy link
                  </button>
                  {store.is_published ? (
                    <button
                      className="btn primary"
                      type="button"
                      onClick={() => window.open(buildPublicUrl(store), '_blank', 'noopener,noreferrer')}
                    >
                      <ExternalLink size={15} /> Visit link
                    </button>
                  ) : (
                    <button className="btn primary" type="button" onClick={() => void publishStore()}>
                      <Globe size={15} /> Publish store
                    </button>
                  )}
                </div>
              </div>

              <nav className="editor-subnav" aria-label="My Store sections">
                <button type="button" className={myStoreTab === 'products' ? 'active' : ''} onClick={() => setMyStoreTab('products')}>Products &amp; Import</button>
                <button type="button" className={myStoreTab === 'orders' ? 'active' : ''} onClick={() => setMyStoreTab('orders')}>Orders ({orders.length})</button>
                <button type="button" className={myStoreTab === 'theme' ? 'active' : ''} onClick={() => setMyStoreTab('theme')}>Theme &amp; Preview</button>
              </nav>

              {myStoreTab === 'products' && (
                <>
                  <div className="page-heading" style={{ marginTop: 0 }}>
                    <div>
                      <h2>Products &amp; import</h2>
                      <p>Edit product price or stock inline, or import products via CSV/Excel.</p>
                    </div>
                    <button type="button" className="btn primary" onClick={() => setProductModal(true)}>
                      <Plus size={16} /> Add product
                    </button>
                  </div>

                  <div className="metric-grid compact">
                    <Metric icon={<Package />} label="Total products" value={String(products.filter(p => !p.is_demo).length)} change="Saved in catalogue" tone="green" />
                    <Metric icon={<Tag />} label="Categories" value={String(categories.length)} change="Store categories" tone="blue" />
                    <Metric icon={<Activity />} label="Low stock" value={String(products.filter(p => !p.is_demo && p.stock <= (p.low_stock_threshold ?? 5)).length)} change="Needs attention" tone="red" />
                    <Metric icon={<TrendingUp />} label="Active" value={String(products.filter(p => p.is_active !== false).length)} change="Visible to shoppers" tone="amber" />
                  </div>

                  <FlexibleImportPanel
                    store={store}
                    loading={loading}
                    error=""
                    file={detailImportFile}
                    fileName={detailImportName}
                    preview={detailImportPreview}
                    columnMapping={detailMapping}
                    createMissingCategories={detailCreateMissingCats}
                    onSelectFile={handleDetailSelectFile}
                    onChangeMapping={handleDetailMappingChange}
                    onToggleMissingCategories={handleDetailToggleMissingCats}
                    onConfirmImport={() => void handleDetailConfirmImport()}
                    onCancel={clearDetailImport}
                    onDownloadCsvTemplate={() => downloadCsvTemplate(categories)}
                    onDownloadExcelTemplate={() => void downloadExcelTemplate(store.slug)}
                  />

                  <div className="panel catalog-panel">
                    <div className="catalog-toolbar">
                      <div className="search-box">
                        <Search size={17} />
                        <input value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="Search products or SKU" />
                      </div>
                    </div>
                    <div className="category-chips">
                      <span>Categories</span>
                      <button type="button" onClick={() => setProductSearch('')}>All</button>
                      {categories.map(c => (
                        <button type="button" key={c.id} onClick={() => setProductSearch(c.name)}>{c.name}</button>
                      ))}
                      <button
                        type="button"
                        className="add-chip"
                        onClick={async () => {
                          const name = window.prompt('New category name?')
                          if (name && store) {
                            const c = await run(() => api.createCategory(store.slug, name), 'Category added')
                            if (c) setCategories(old => [...old, c])
                          }
                        }}
                      >
                        <Plus size={13} /> Add category
                      </button>
                    </div>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th>SKU</th>
                            <th>Category</th>
                            <th>Price</th>
                            <th>Stock</th>
                            <th>Status</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredProducts.map(p => (
                            <tr key={p.id}>
                              <td>
                                <div className="product-cell">
                                  {p.image_url ? (
                                    <img src={p.image_url} alt="" onError={e => { e.currentTarget.style.display = 'none' }} />
                                  ) : (
                                    <div className="product-placeholder"><ShoppingBag size={17} /></div>
                                  )}
                                  <div>
                                    <b>{p.name} {p.is_demo && <span className="badge gray">Demo</span>}</b>
                                    <small>{p.description || 'No description'}</small>
                                  </div>
                                </div>
                              </td>
                              <td><code>{p.sku || '—'}</code></td>
                              <td>{categories.find(c => c.id === p.category)?.name || 'Uncategorised'}</td>
                              <td>
                                <input
                                  className="table-edit price-edit"
                                  aria-label={`Price for ${p.name}`}
                                  defaultValue={String(p.price)}
                                  onBlur={e => { if (e.target.value !== String(p.price)) void saveProductEdit(p, 'price', e.target.value) }}
                                />
                              </td>
                              <td>
                                <input
                                  className={`table-edit stock-edit ${p.stock <= (p.low_stock_threshold ?? 5) ? 'warning-stock' : ''}`}
                                  aria-label={`Stock for ${p.name}`}
                                  defaultValue={String(p.stock)}
                                  type="number"
                                  min="0"
                                  onBlur={e => { if (e.target.value !== String(p.stock)) void saveProductEdit(p, 'stock', e.target.value) }}
                                />
                              </td>
                              <td>
                                <span className={`status-pill ${p.is_active === false ? 'inactive' : 'active'}`}>
                                  {p.is_active === false ? 'Inactive' : 'Active'}
                                </span>
                              </td>
                              <td>
                                <button type="button" className="icon-btn danger-icon" title="Delete product" onClick={() => void deleteProduct(p)}>
                                  <Trash2 size={16} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {filteredProducts.length === 0 && (
                        <Empty icon={<Package />} title="No matching products" text="Try another search or upload a product file above." />
                      )}
                    </div>
                  </div>
                </>
              )}

              {myStoreTab === 'orders' && (
                <>
                  <div className="page-heading" style={{ marginTop: 0 }}>
                    <div>
                      <h2>Orders</h2>
                      <p>Track fulfilment, COD collection, and customer orders.</p>
                    </div>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={async () => {
                        await loadStoreData(store)
                        api.myOrders().then(setMyOrders).catch(e => setError(String(e)))
                      }}
                    >
                      Refresh orders <ArrowRight size={15} />
                    </button>
                  </div>

                  <nav className="editor-subnav" aria-label="Orders tabs">
                    <button type="button" className={ordersTab === 'store' ? 'active' : ''} onClick={() => setOrdersTab('store')}>
                      Store orders ({orders.length})
                    </button>
                    <button type="button" className={ordersTab === 'customer' ? 'active' : ''} onClick={() => setOrdersTab('customer')}>
                      Customer orders ({myOrders.length})
                    </button>
                  </nav>

                  {ordersTab === 'customer' && (
                    <div className="panel">
                      <div className="panel-heading">
                        <div>
                          <h2>My customer orders</h2>
                          <p>Orders placed by your signed-in account.</p>
                        </div>
                        <ShoppingBag size={18} />
                      </div>
                      {myOrders.length ? (
                        myOrders.map(order => (
                          <div className="section-row" key={`mine-${order.id}`}>
                            <div>
                              <b>{order.order_number} · {order.store_name}</b>
                              <small>{order.items.map(item => `${item.name} × ${item.quantity}`).join(', ')} · {order.created_at.slice(0, 10)}</small>
                              <small>Fulfilment: {order.status} · Payment: {order.payment_status} ({order.payment_method.toUpperCase()}) · Total: {money(order.total)}</small>
                            </div>
                            {['placed', 'confirmed'].includes(order.status) && !['paid', 'authorized'].includes(order.payment_status) && (
                              <button type="button" className="btn ghost" onClick={() => void cancelMyOrder(order.order_number)}>Cancel</button>
                            )}
                          </div>
                        ))
                      ) : (
                        <Empty icon={<ClipboardList />} title="No customer orders yet" text="Orders placed by this account will appear here." />
                      )}
                    </div>
                  )}

                  {ordersTab === 'store' && (
                    <div className="panel">
                      <div className="panel-heading">
                        <div>
                          <h2>{store.name} orders</h2>
                          <p>Scoped strictly to this store.</p>
                        </div>
                        <span className="badge green">{orders.length} saved</span>
                      </div>

                      {orders.length ? (
                        <div className="orders-container">
                          {orders.map(order => (
                            <div className="order-card-modern" key={order.id}>
                              <div className="order-card-header">
                                <div className="order-header-id">
                                  <Package size={16} className="order-id-icon" />
                                  <span className="order-id-text">{order.order_number}</span>
                                </div>
                                <div className="order-header-badges">
                                  <span className={`order-status-badge ${order.status}`}>{order.status}</span>
                                  <span className={`order-payment-pill ${order.payment_status}`}>{order.payment_status}</span>
                                </div>
                              </div>

                              <div className="order-customer-section">
                                <span className="order-info-chip"><User size={13} /><strong>{order.customer_name}</strong></span>
                                <span className="order-customer-divider">·</span>
                                <span className="order-info-chip"><Phone size={13} /><span>{order.customer_phone}</span></span>
                                <span className="order-customer-divider">·</span>
                                <span className="order-info-chip"><Calendar size={13} /><span>{order.created_at ? order.created_at.slice(0, 10) : ''}</span></span>
                              </div>

                              <div className="order-products-section">
                                <div className="order-section-title"><Package size={13} /> Products ({order.items.length})</div>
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

                              <div className="order-address-section">
                                <div className="order-section-title"><MapPin size={13} /> Delivery address</div>
                                <div className="order-address-content">
                                  <span>{[order.delivery_address?.line1, order.delivery_address?.city, order.delivery_address?.postal_code, order.delivery_address?.country].filter(Boolean).join(', ')}</span>
                                </div>
                              </div>

                              <div className="order-footer-bar">
                                <div className="order-footer-financials">
                                  <div className="order-payment-method-box">
                                    <CreditCard size={14} /><span>Payment:</span><strong>{order.payment_method.toUpperCase()}</strong>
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
                                      onChange={e => void updateOrder(order.order_number, e.target.value)}
                                      aria-label={`Update fulfilment status for order ${order.order_number}`}
                                    >
                                      <option value={order.status}>{order.status}</option>
                                      {(nextOrderStatuses[order.status] || []).map(s => (
                                        <option key={s} value={s}>{s}</option>
                                      ))}
                                    </select>
                                  </label>
                                  {order.payment_method === 'cod' && order.status === 'delivered' && order.payment_status === 'pending' && (
                                    <button type="button" className="btn secondary small-btn order-cod-btn" onClick={() => void collectCod(order.order_number)}>
                                      Confirm COD collected
                                    </button>
                                  )}
                                </div>
                              </div>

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
                        <Empty icon={<ClipboardList />} title="No orders for this store" text="Customer orders will appear here after checkout." />
                      )}
                    </div>
                  )}
                </>
              )}

              {myStoreTab === 'theme' && (
                <>
                  <div className="panel theme-settings-panel">
                    <div className="form-grid">
                      <Field label="Primary colour"><input type="color" value={themeColor} onChange={e => setThemeColor(e.target.value)} /></Field>
                      <Field label="Background colour"><input type="color" value={themeBg} onChange={e => setThemeBg(e.target.value)} /></Field>
                      <Field label="Font">
                        <select value={themeFont} onChange={e => setThemeFont(e.target.value)}>
                          <option>Inter, sans-serif</option>
                          <option>Arial, sans-serif</option>
                          <option>Georgia, serif</option>
                          <option>system-ui, sans-serif</option>
                        </select>
                      </Field>
                      <Field label="Product layout">
                        <select value={themeLayout} onChange={e => setThemeLayout(e.target.value)}>
                          <option value="grid">Grid</option>
                          <option value="list">List</option>
                        </select>
                      </Field>
                    </div>
                    <div className="feature-tags">
                      {[['hero', 'Hero'], ['categories', 'Categories'], ['products', 'Products'], ['contact', 'Contact footer']].map(([id, label]) => (
                        <label key={id}>
                          <input type="checkbox" checked={themeSections.includes(id)} onChange={() => void toggleHomeSection(id)} /> {label}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="theme-grid">
                    {themeOptions.map(t => (
                      <button type="button" key={t.id} className={`theme-card ${selectedTheme === t.id ? 'selected' : ''}`} onClick={() => setSelectedTheme(t.id)}>
                        <div className="theme-mock large" style={{ background: t.bg }}>
                          <div className="mock-head" style={{ background: t.color }} />
                          <div className="mock-hero" style={{ background: `linear-gradient(115deg,${t.color},${t.bg})` }} />
                          <div className="mock-title" style={{ background: t.color }} />
                          <div className="mock-cards"><i /><i /><i /></div>
                        </div>
                        <div className="theme-card-copy">
                          <div><b>{t.name}</b><small>{t.desc}</small></div>
                          {selectedTheme === t.id && <CheckCircle2 size={18} />}
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="button-row" style={{ margin: '14px 0 18px' }}>
                    <button type="button" className="btn secondary" disabled={loading} onClick={() => void saveTheme()}>
                      <Check size={15} /> Save theme ({theme.name})
                    </button>
                    <button type="button" className="btn primary" disabled={loading} onClick={() => void publishStore()}>
                      <Globe size={15} /> {store.is_published ? 'Republish store' : 'Publish store'}
                    </button>
                  </div>

                  <div
                    className={`storefront-shell theme-${selectedTheme} layout-${themeLayout}`}
                    style={{ '--shop-accent': theme.color, '--shop-bg': theme.bg, fontFamily: themeFont } as React.CSSProperties}
                  >
                    <div className="shop-top">
                      <div className="shop-logo">
                        {(store.logo_image || store.logo) ? <img src={store.logo_image || store.logo} alt="" /> : <Leaf size={19} />}
                        <b>{store.name}</b>
                      </div>
                      <div className="shop-links">
                        <button type="button" onClick={() => setStorefrontQuery('')}>Home</button>
                        <button type="button" onClick={() => setStorefrontQuery('')}>All products</button>
                      </div>
                    </div>
                    {themeSections.includes('hero') && (store.banner_image || store.banner_url) && (
                      <img className="store-banner" src={store.banner_image || store.banner_url} alt="Store banner" />
                    )}
                    <div className="shop-hero" style={{ display: themeSections.includes('hero') ? '' : 'none' }}>
                      <div>
                        <span className="badge green">WELCOME TO OUR STORE</span>
                        <h2>{store.name}, made for you.</h2>
                        <p>{businessDescription || 'Thoughtful picks for your everyday life.'}</p>
                        <button type="button" className="btn primary" onClick={() => document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth' })}>
                          Shop collection <ArrowRight size={16} />
                        </button>
                      </div>
                      <div className="shop-hero-art">
                        <div className="art-circle"><Leaf size={55} /></div>
                        <div className="art-card"><ShoppingBag size={25} /><b>Good things inside</b><small>Thoughtfully picked</small></div>
                      </div>
                    </div>
                    <div className="shop-category-row" style={{ display: themeSections.includes('categories') ? '' : 'none' }}>
                      {storefrontCategories.map(c => (
                        <button type="button" key={c.id} onClick={() => setStorefrontQuery(c.name)}>
                          {c.name} <ArrowRight size={13} />
                        </button>
                      ))}
                    </div>
                    <div id="shop-products" className="shop-products-head" style={{ display: themeSections.includes('products') ? '' : 'none' }}>
                      <div><span className="eyebrow">THE COLLECTION</span><h2>Popular picks</h2></div>
                      <div className="search-box">
                        <Search size={15} />
                        <input value={storefrontQuery} onChange={e => setStorefrontQuery(e.target.value)} placeholder="Search products" />
                      </div>
                    </div>
                    <div className="shop-product-grid" style={{ display: themeSections.includes('products') ? '' : 'none' }}>
                      {storefrontProducts
                        .filter(p => p.is_active !== false && `${p.name} ${p.description || ''} ${storefrontCategories.find(c => c.id === p.category)?.name || ''}`.toLowerCase().includes(storefrontQuery.toLowerCase()))
                        .map(p => (
                          <div className="shop-product-card" key={p.id}>
                            <div className="shop-product-img">
                              {p.image_url ? <img src={p.image_url} alt={p.name} /> : <ShoppingBag size={30} />}
                              <span>{p.stock > 0 ? 'IN STOCK' : 'OUT OF STOCK'}</span>
                            </div>
                            <div className="shop-product-info">
                              <small>{storefrontCategories.find(c => c.id === p.category)?.name || 'Essentials'}</small>
                              <h3>{p.name}</h3>
                              <p>{p.description}</p>
                              <div><b>{money(p.price)}</b></div>
                            </div>
                          </div>
                        ))}
                    </div>
                    {storefrontProducts.length === 0 && (
                      <Empty icon={<ShoppingBag />} title="Your first products go here" text="Add or import products in Products & Import to populate your storefront." />
                    )}
                    <div className="shop-footer" style={{ display: themeSections.includes('contact') ? '' : 'none' }}>
                      <b>{store.name}</b>
                      <span>Contact {store.contact_email || store.phone || 'store owner'}</span>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* ===================== AI ASSISTANT ===================== */}
          {page === 'assistant' && (
            <section className="page-content assistant-page">
              <div className="page-heading">
                <div>
                  <div className="eyebrow">STORE-SCOPED GROQ ASSISTANT</div>
                  <h1>Ask about your store</h1>
                  <p>Pick a store and ask questions about inventory, low stock, and saved orders.</p>
                </div>
                <span className="ai-status"><i /> {store ? `Store: ${store.name}` : 'Select a store'}</span>
              </div>

              <div className="assistant-layout">
                <div className="panel chat-panel">
                  <label className="assistant-store-select">
                    Selected store
                    <select
                      aria-label="Select assistant store"
                      value={store?.slug || ''}
                      disabled={!stores.length || chatLoading}
                      onChange={async e => {
                        const selected = stores.find(s => s.slug === e.target.value)
                        if (selected) {
                          await loadStoreData(selected)
                          setChat([{ role: 'assistant', text: `Selected ${selected.name}. Ask anything about this store's products or orders.` }])
                          setRetryQuestion('')
                        }
                      }}
                    >
                      <option value="">Select a store</option>
                      {stores.map(s => <option key={s.id} value={s.slug}>{s.name}</option>)}
                    </select>
                  </label>

                  <div className="chat-heading">
                    <div className="bot-avatar"><Bot size={21} /></div>
                    <div>
                      <b>SmartStore assistant (Groq)</b>
                      <small><i /> Store scope: {store?.slug || 'not selected'}</small>
                    </div>
                    <span className="badge green">Data-aware</span>
                  </div>

                  <div className="chat-messages">
                    {chat.map((m, i) => (
                      <div key={i} className={`chat-message ${m.role}`}>
                        <div className="message-avatar">{m.role === 'assistant' ? <Sparkles size={15} /> : <Users size={15} />}</div>
                        <div className="message-body">
                          <p>{m.text}</p>
                          {m.source && (
                            <div className="source-box">
                              <b><CheckCircle2 size={13} /> Data behind this answer</b>
                              <small>{m.source}</small>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {chatLoading && (
                    <div className="chat-message assistant">
                      <div className="message-avatar"><Sparkles size={15} /></div>
                      <div className="message-body"><p>Checking your store data with Groq...</p></div>
                    </div>
                  )}

                  {retryQuestion && (
                    <button type="button" className="text-btn" onClick={() => void sendAssistantQuestion(retryQuestion, false)}>
                      Retry last question
                    </button>
                  )}

                  <div className="suggested-prompts">
                    {[
                      'Which products are low on stock?',
                      'What is my revenue and order count?',
                      'What are my top 5 selling products this month?',
                    ].map(q => (
                      <button type="button" key={q} onClick={() => setChatInput(q)}>
                        {q} <ArrowRight size={13} />
                      </button>
                    ))}
                  </div>

                  <form className="chat-input-row" onSubmit={askAssistant}>
                    <input value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder="Ask about your selected store..." aria-label="Question" />
                    <button className="btn primary" disabled={!chatInput.trim() || chatLoading || !store} type="submit">
                      {chatLoading ? '...' : <ArrowRight size={17} />}
                    </button>
                  </form>

                  <div className="chat-disclaimer">
                    <CheckCircle2 size={13} /> Read-only and store-scoped on the server.
                  </div>
                </div>

                <div className="assistant-side">
                  <div className="panel">
                    <div className="panel-heading">
                      <div><h2>Things I can help with</h2><p>Powered by Groq &amp; live store data</p></div>
                      <Sparkles size={18} />
                    </div>
                    {[
                      ['Inventory health', 'Low stock and items to reorder'],
                      ['Sales summary', 'Order counts and revenue from saved records'],
                      ['Product performance', 'Top five products this month'],
                      ['Weekly comparison', 'Current vs previous week with exact dates'],
                    ].map(([a, b]) => (
                      <div className="capability-row" key={a}>
                        <span><Check size={14} /></span>
                        <div><b>{a}</b><small>{b}</small></div>
                      </div>
                    ))}
                  </div>
                  <div className="panel safety-card">
                    <div className="safety-icon"><ShieldIcon /></div>
                    <h3>Store isolation enforced</h3>
                    <p>Every assistant call sends your selected store slug and verifies ownership on the backend before calling Groq.</p>
                    <ul>
                      <li>Read-only queries</li>
                      <li>Tenant-isolated context</li>
                      <li>Backed by real database facts</li>
                    </ul>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>

        <footer className="app-footer">
          <span className="vac-powered">Powered by VAC Technologies</span>
          <span><i /> Multi-tenant store builder</span>
          <span>SmartStore Workspace</span>
        </footer>
      </main>

      {/* Mobile-first sticky bottom navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {navItems.map(n => (
          <button
            key={`mob-${n.id}`}
            type="button"
            className={`mobile-bottom-btn ${page === n.id ? 'active' : ''}`}
            onClick={() => {
              setPage(n.id)
              if (n.id === 'mystore' && myStoreMode === 'wizard' && !wizardStore && !wizardForm.name) {
                setMyStoreMode('list')
              }
              setError('')
            }}
          >
            <n.icon size={19} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>

      {productModal && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setProductModal(false) }}>
          <div className="modal">
            <div className="modal-head">
              <div><h2>Add a product</h2><p>Add product details to your live catalogue.</p></div>
              <button type="button" className="icon-btn" onClick={() => setProductModal(false)}><X size={18} /></button>
            </div>
            <div className="form-grid">
              <Field label="Product name *"><input value={newProduct.name} onChange={e => setNewProduct({ ...newProduct, name: e.target.value })} placeholder="Product name" /></Field>
              <Field label="SKU *"><input value={newProduct.sku} onChange={e => setNewProduct({ ...newProduct, sku: e.target.value })} placeholder="e.g. PROD-001" /></Field>
              <Field label="Price (₹) *"><input type="number" min="0" step="0.01" value={newProduct.price} onChange={e => setNewProduct({ ...newProduct, price: e.target.value })} placeholder="0.00" /></Field>
              <Field label="Stock *"><input type="number" min="0" value={newProduct.stock} onChange={e => setNewProduct({ ...newProduct, stock: e.target.value })} placeholder="0" /></Field>
              <Field label="Category">
                <select value={newProduct.category} onChange={e => setNewProduct({ ...newProduct, category: e.target.value })}>
                  <option value="">Uncategorised</option>
                  {categories.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Image URL"><input value={newProduct.image_url} onChange={e => setNewProduct({ ...newProduct, image_url: e.target.value })} placeholder="https://..." /></Field>
              <div className="field full-field">
                <label>Description</label>
                <textarea value={newProduct.description} onChange={e => setNewProduct({ ...newProduct, description: e.target.value })} placeholder="Short product description" />
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setProductModal(false)}>Cancel</button>
              <button type="button" className="btn primary" onClick={() => void createOneProduct()} disabled={loading}>Save product <Check size={15} /></button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast"><CheckCircle2 size={16} />{toast}</div>}
    </div>
  )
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
        <div className="login-brand" style={{ justifyContent: 'center' }}>
          <img src={vacLogo} alt="VAC Technologies" className="vac-logo-img" />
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
          <ArrowRight size={16} />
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
        <div className="vac-powered" style={{ textAlign: 'center', marginTop: '8px' }}>
          Powered by VAC Technologies
        </div>
      </form>
    </div>
  )
}

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname)
  const [authenticated, setAuthenticated] = useState(hasToken())
  const [userEmail, setUserEmail] = useState('')

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname)
    const onSync = () => setAuthenticated(hasToken())
    window.addEventListener('popstate', onPop)
    window.addEventListener('storage', onSync)
    window.addEventListener('smartstore:auth-expired', onSync)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('storage', onSync)
      window.removeEventListener('smartstore:auth-expired', onSync)
    }
  }, [])

  if (/^\/store(?:\/|$)/i.test(pathname)) {
    let slug = ''
    try { slug = decodeURIComponent(pathname.split('/')[2] || '') } catch { slug = '__invalid_store_slug__' }
    return <PublicStorefront slug={slug} />
  }

  if (!authenticated) {
    return <AuthScreen onAuthenticated={email => { setUserEmail(email); setAuthenticated(true) }} />
  }

  return <WorkspaceApp onSignOut={() => { logout(); setAuthenticated(false) }} initialEmail={userEmail} />
}

function Metric({ icon, label, value, change, tone }: { icon: React.ReactNode; label: string; value: string; change: string; tone: string }) {
  return (
    <div className="metric-card">
      <div className={`metric-icon ${tone}`}>{icon}</div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-change">{change}</div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="field"><label>{label}</label>{children}</div>
}

function Empty({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="empty-state"><div>{icon}</div><b>{title}</b><p>{text}</p></div>
}

function ShieldIcon() {
  return <CheckCircle2 size={22} />
}

export default App
