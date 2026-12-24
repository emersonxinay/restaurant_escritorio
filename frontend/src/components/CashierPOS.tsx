import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../lib/api';
import { Icon, Icons } from '../utils/icons';
import DeliveryMap from './DeliveryMap';
import { cashierAPI } from '../services/cashierService';
import { printTicket, getSavedPrinterConfig, getEffectivePrinterConfig } from '../services/printer';

interface CashierPOSProps {
  initialTableId?: number | null;
  initialDeliveryType?: 'to_go' | 'pickup' | 'delivery' | 'dine_in';
  onOrderCompleted?: () => void;
}

export default function CashierPOS({ initialTableId, initialDeliveryType, onOrderCompleted }: CashierPOSProps = {}) {
  const [searchParams] = useSearchParams();
  const tableFromUrl = initialTableId || Number(searchParams.get('table')) || null;

  const [categories, setCategories] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [tables, setTables] = useState<any[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<number | null>(tableFromUrl);
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  
  const loadDraft = () => {
    try {
      const raw = localStorage.getItem('hazuki_cashier_draft');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const initialDraft = useMemo(() => loadDraft(), []);

  const [cart, setCart] = useState<any[]>(() => initialDraft?.cart || []);
  
  const [customerName, setCustomerName] = useState<string>(() => initialDraft?.customerName || '');
  const [customerPhone, setCustomerPhone] = useState<string>(() => initialDraft?.customerPhone || '');
  const [deliveryType, setDeliveryType] = useState<string>(() => (initialDeliveryType || (tableFromUrl ? 'dine_in' : initialDraft?.deliveryType || 'pickup')));

  useEffect(() => {
    if (tableFromUrl) {
      setDeliveryType('dine_in');
      setSelectedTableId(tableFromUrl);
    } else if (initialDeliveryType) {
      setDeliveryType(initialDeliveryType);
    }
  }, [tableFromUrl, initialDeliveryType]);
  const [deliveryAddress, setDeliveryAddress] = useState(() => {
    try {
      const raw = localStorage.getItem('hazuki_restaurant_origin');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.address) return parsed.address;
      }
    } catch {
      // ignore
    }
    return 'Av. Quilín 6957, Peñalolén, Santiago';
  });
  const [deliveryFee, setDeliveryFee] = useState<number>(0);
  const [deliveryLat, setDeliveryLat] = useState<number | undefined>(undefined);
  const [deliveryLng, setDeliveryLng] = useState<number | undefined>(undefined);
  const [deliveryStreetNumber, setDeliveryStreetNumber] = useState(() => {
    try {
      const raw = localStorage.getItem('hazuki_restaurant_origin');
      const addr = raw ? JSON.parse(raw)?.address : 'Av. Quilín 6957, Peñalolén, Santiago';
      const match = String(addr || '').match(/\b\d{1,6}\b/);
      return match ? match[0] : '';
    } catch {
      return '6957';
    }
  });
  const [deliveryPropertyType, setDeliveryPropertyType] = useState('house');
  const [deliveryApartmentNumber, setDeliveryApartmentNumber] = useState('');
  const [deliveryReferences, setDeliveryReferences] = useState('');
  const [isDeliveryValid, setIsDeliveryValid] = useState(true);
  const [showDeliveryMapModal, setShowDeliveryMapModal] = useState(false);
  const [notes, setNotes] = useState<string>(() => initialDraft?.notes || '');

  useEffect(() => {
    try {
      localStorage.setItem(
        'hazuki_cashier_draft',
        JSON.stringify({ cart, customerName, customerPhone, deliveryType, notes })
      );
    } catch {
      // ignore storage errors
    }
  }, [cart, customerName, customerPhone, deliveryType, notes]);
  
  const [customerHistory, setCustomerHistory] = useState<any>(null);
  const [isSearchingCustomer, setIsSearchingCustomer] = useState(false);
  const [showCustomerHistory, setShowCustomerHistory] = useState(false);
  
  // Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card_transbank' | 'mixed'>('cash');
  const [tipInput, setTipInput] = useState('0');
  const [tipType, setTipType] = useState<'percent'|'fixed'>('percent');
  const [cashReceived, setCashReceived] = useState('');
  const [mixedCash, setMixedCash] = useState('');
  const [mixedCard, setMixedCard] = useState('');
  
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [posToast, setPosToast] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);

  const showToast = (type: 'success' | 'warning', text: string) => {
    setPosToast({ type, text });
    setTimeout(() => setPosToast(null), 5000);
  };

  useEffect(() => {
    fetchData();
  }, []);


  const fetchData = async () => {
    try {
      setLoading(true);
      const [catsRes, prodsRes, tablesRes] = await Promise.all([
        api.get('/public/categories'),
        api.get('/public/products'),
        api.get('/tables').catch(() => ({ data: [] }))
      ]);
      const categoriesData = catsRes.data.categories || catsRes.data || [];
      const productsData = prodsRes.data.products || prodsRes.data || [];
      const tablesData = tablesRes.data?.tables || tablesRes.data || [];
      
      setCategories(categoriesData);
      setProducts(productsData);
      setTables(tablesData);
      setSelectedCategory(null); // Mostrar "Todos" por defecto para que el catálogo nunca aparezca vacío
    } catch (err) {
      console.error('Error fetching data:', err);
      alert('Error al cargar productos');
    } finally {
      setLoading(false);
    }
  };

  const filteredProducts = useMemo(() => {
    let result = products;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(p => p.name.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q));
    } else if (selectedCategory) {
      const childIds = categories
        .filter((c) => c.parent_id === selectedCategory)
        .map((c) => c.id);
      const validIds = new Set([selectedCategory, ...childIds]);
      result = result.filter(p => validIds.has(p.category_id));
    }
    return result;
  }, [products, selectedCategory, searchQuery]);

  const subtotal = cart.reduce((acc, item) => acc + (item.price * item.quantity), 0);
  const total = subtotal + (deliveryType === 'delivery' ? Number(deliveryFee) : 0);

  const addToCart = (product: any) => {
    setCart(prev => {
      const existing = prev.find(i => i.id === product.id);
      if (existing) {
        return prev.map(i => i.id === product.id ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { ...product, quantity: 1 }];
    });
  };

  const updateQuantity = (id: number, delta: number) => {
    setCart(prev => prev.map(i => {
      if (i.id === id) {
        return { ...i, quantity: Math.max(0, i.quantity + delta) };
      }
      return i;
    }).filter(i => i.quantity > 0));
  };

  const updateItemNotes = (id: number, notes: string) => {
    setCart(prev => prev.map(i => i.id === id ? { ...i, notes } : i));
  };

  const computedTip = useMemo(() => {
    const val = Number(tipInput) || 0;
    if (tipType === 'percent') {
      return Math.round(total * (val / 100));
    }
    return val;
  }, [tipInput, tipType, total]);

  const finalTotal = total + computedTip;

  const handleSendWithoutPayment = async () => {
    if (cart.length === 0) {
      showToast('warning', 'Agrega al menos 1 producto del catálogo.');
      return;
    }
    if (deliveryType === 'dine_in' && !selectedTableId) {
      showToast('warning', 'Selecciona una Mesa antes de enviar a Cocina/Barra.');
      return;
    }
    setSubmitting(true);
    try {
      const orderData = {
        customer_name: customerName.trim() || (selectedTableId ? `Mesa ${selectedTableId}` : 'Cliente POS'),
        customer_phone: customerPhone.trim() || '000000000',
        delivery_type: deliveryType,
        table_id: deliveryType === 'dine_in' ? selectedTableId : null,
        subtotal,
        total: subtotal,
        discount_amount: 0,
        notes: notes.trim() || undefined,
        items: cart.map((item) => ({
          product_id: item.id,
          quantity: item.quantity,
          price: Number(item.price),
          notes: item.notes || '',
        })),
      };
      const res = await api.post('/orders', orderData);
      const newOrder = res.data.order || res.data;

      // Imprimir comanda automáticamente en Cocina/Barra (o en Caja si no hay impresora en cocina/barra)
      try {
        const printerCfg = getEffectivePrinterConfig('cocina');
        if (printerCfg.type === 'usb' || (printerCfg.type === 'network' && printerCfg.host)) {
          await printTicket(
            {
              header: 'COMANDA COCINA / BARRA',
              subHeader: deliveryType === 'dine_in' && selectedTableId ? `MESA ${selectedTableId}` : 'PARA LLEVAR',
              orderNumber: newOrder.order_number || newOrder.id,
              tableName: selectedTableId ? `Mesa ${selectedTableId}` : undefined,
              waiterName: customerName.trim() || undefined,
              items: cart.map((i) => ({ name: i.name, quantity: i.quantity, price: Number(i.price), notes: i.notes })),
              total: subtotal,
              footer: notes.trim() || '--- FIN COMANDA ---',
            },
            printerCfg
          );
        }
      } catch {
        // No bloquear el envío si la impresora está apagada
      }

      localStorage.removeItem('hazuki_cashier_draft');
      setCart([]);
      setNotes('');
      showToast('success', `Pedido ${newOrder.order_number || `#${newOrder.id}`} enviado e impreso.`);
      if (onOrderCompleted) onOrderCompleted();
    } catch (err: any) {
      showToast('warning', err?.response?.data?.message || 'Error al enviar el pedido a Cocina/Barra.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenPayment = () => {
    if (cart.length === 0) {
      showToast('warning', 'El carrito está vacío.');
      return;
    }
    if (deliveryType === 'dine_in' && !selectedTableId) {
      showToast('warning', 'Selecciona una Mesa antes de continuar.');
      return;
    }
    if (deliveryType === 'delivery' && !deliveryAddress.trim()) {
      showToast('warning', 'Selecciona la dirección de entrega en el mapa.');
      return;
    }
    if (!customerName.trim()) {
      setCustomerName(deliveryType === 'dine_in' && selectedTableId ? `Mesa ${selectedTableId}` : 'Cliente POS');
    }
    setTipInput(deliveryType === 'dine_in' ? '10' : '0');
    setPaymentMethod('cash');
    setCashReceived('');
    setMixedCash('');
    setMixedCard('');
    setShowPaymentModal(true);
  };

  const handleProcessOrderAndPayment = async () => {
    try {
      setSubmitting(true);
      
      const orderData = {
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_type: deliveryType,
        delivery_address: deliveryType === 'delivery' ? deliveryAddress : undefined,
        delivery_lat: deliveryType === 'delivery' ? deliveryLat : undefined,
        delivery_lng: deliveryType === 'delivery' ? deliveryLng : undefined,
        delivery_street_number: deliveryType === 'delivery' ? deliveryStreetNumber : undefined,
        delivery_property_type: deliveryType === 'delivery' ? deliveryPropertyType : undefined,
        delivery_apartment_number: deliveryType === 'delivery' ? deliveryApartmentNumber : undefined,
        delivery_references: deliveryType === 'delivery' ? deliveryReferences : undefined,
        delivery_fee: deliveryType === 'delivery' ? Number(deliveryFee) : 0,
        subtotal,
        total, // The backend expects the base total. Tip is calculated from excess payment.
        notes,
        items: cart.map(item => ({
          product_id: item.id,
          product_name: item.name,
          price: item.price,
          quantity: item.quantity,
          notes: item.notes
        }))
      };

      const res = await api.post('/orders', {
        ...orderData,
        table_id: deliveryType === 'dine_in' ? selectedTableId : null,
      });
      const newOrder = res.data.order || res.data;
      
      if (newOrder && newOrder.id) {
        // Process Payment
        if (paymentMethod === 'mixed') {
          const cashToRegister = Number(mixedCash) || 0;
          const cardToRegister = Number(mixedCard) || 0;
          if (cashToRegister > 0) {
            await cashierAPI.processPayment(newOrder.id, { amount: cashToRegister, method: 'cash' });
          }
          if (cardToRegister > 0) {
            await cashierAPI.processPayment(newOrder.id, { amount: cardToRegister, method: 'card_transbank' });
          }
        } else {
          await cashierAPI.processPayment(newOrder.id, {
            amount: finalTotal,
            method: paymentMethod
          });
        }

        // Set status back to confirmed so it goes to KDS
        await api.patch(`/orders/${newOrder.id}/status`, { status: 'confirmed' });

        // Auto-print the ticket for the customer using configured Caja printer (Network / Bluetooth / USB)
        try {
          await printTicket(
            {
              header: 'HAZUKI POS',
              subHeader: 'COMPROBANTE DE VENTA',
              orderNumber: newOrder.order_number || newOrder.id,
              tableName: deliveryType === 'dine_in' ? (selectedTableId ? `Mesa ${selectedTableId}` : 'Mesa') : deliveryType === 'delivery' ? 'Delivery' : 'Retiro / Para Llevar',
              waiterName: customerName || 'Cliente',
              items: cart.map((item) => ({
                name: item.name,
                quantity: item.quantity,
                price: Number(item.price),
                notes: item.notes,
              })),
              subtotal,
              total,
              footer: 'Gracias por su preferencia',
            },
            getSavedPrinterConfig('caja')
          );
          showToast('success', `Pedido ${newOrder.order_number || `#${newOrder.id}`} cobrado y enviado a Cocina/Barra.`);
        } catch (printErr: any) {
          console.error('Error al imprimir el ticket', printErr);
          showToast(
            'warning',
            `Pedido ${newOrder.order_number || `#${newOrder.id}`} enviado a Cocina/Barra. Impresora: ${printErr?.response?.data?.message || printErr?.message || 'sin conexión'}`
          );
        }
      }

      setShowPaymentModal(false);
      
      // Reset form and clear persisted draft
      localStorage.removeItem('hazuki_cashier_draft');
      setCart([]);
      if (onOrderCompleted) onOrderCompleted();
      setCustomerName('');
      setCustomerPhone('');
      setDeliveryType('pickup');
      setDeliveryAddress('');
      setDeliveryFee(0);
      setDeliveryLat(undefined);
      setDeliveryLng(undefined);
      setDeliveryStreetNumber('');
      setDeliveryPropertyType('house');
      setDeliveryApartmentNumber('');
      setDeliveryReferences('');
      setIsDeliveryValid(true);
      setCustomerHistory(null);
      setNotes('');
      
    } catch (err: any) {
      console.error(err);
      alert(err.response?.data?.message || 'Error al procesar el pedido o pago');
    } finally {
      setSubmitting(false);
    }
  };

  // Búsqueda automática al escribir el teléfono
  useEffect(() => {
    if (customerPhone && customerPhone.length >= 8) {
      const delayDebounceFn = setTimeout(() => {
        if (!isSearchingCustomer) handleSearchCustomer();
      }, 500);
      return () => clearTimeout(delayDebounceFn);
    } else if (customerPhone.length === 0) {
      setCustomerHistory(null);
    }
  }, [customerPhone]);

  const handleSearchCustomer = async () => {
    if (!customerPhone || customerPhone.length < 5) return;
    setIsSearchingCustomer(true);
    try {
      const response = await api.get(`/orders/customer/${customerPhone}`);
      const data = response.data;
      
      if (!customerName) setCustomerName(data.name || '');
      setCustomerHistory(data);
      
      // Auto-fill delivery details if in delivery mode
      if (deliveryType === 'delivery' && data.last_delivery_address) {
        setDeliveryAddress(data.last_delivery_address);
        if (data.last_delivery_lat) setDeliveryLat(data.last_delivery_lat);
        if (data.last_delivery_lng) setDeliveryLng(data.last_delivery_lng);
        setDeliveryStreetNumber(data.last_delivery_street_number || '');
        setDeliveryPropertyType(data.last_delivery_property_type || 'house');
        setDeliveryApartmentNumber(data.last_delivery_apartment_number || '');
        setDeliveryReferences(data.last_delivery_references || '');
        setIsDeliveryValid(true);
      }
    } catch (error: any) {
      if (error.response?.status !== 404) {
        console.error('Error searching customer:', error);
      } else {
        alert('No se encontró historial para este número.');
      }
      setCustomerHistory(null);
    } finally {
      setIsSearchingCustomer(false);
    }
  };

  const handleRepeatOrder = (order: any) => {
    const newCart = order.order_items.map((item: any) => ({
      id: item.product?.id || item.product_id,
      name: item.product?.name || item.product_name,
      price: item.product?.price || item.price,
      quantity: item.quantity,
      image_url: item.product?.image_url
    }));
    setCart(newCart);
    
    if (order.delivery_type === 'delivery') {
      setDeliveryType('delivery');
      if (order.delivery_address) setDeliveryAddress(order.delivery_address);
      if (order.delivery_lat) setDeliveryLat(order.delivery_lat);
      if (order.delivery_lng) setDeliveryLng(order.delivery_lng);
      if (order.delivery_street_number) setDeliveryStreetNumber(order.delivery_street_number);
      if (order.delivery_property_type) setDeliveryPropertyType(order.delivery_property_type);
      if (order.delivery_apartment_number) setDeliveryApartmentNumber(order.delivery_apartment_number);
      if (order.delivery_references) setDeliveryReferences(order.delivery_references);
      if (order.delivery_fee) setDeliveryFee(order.delivery_fee);
    } else if (order.delivery_type) {
      setDeliveryType(order.delivery_type);
    }
    
    setShowCustomerHistory(false);
  };

  const [mobilePosTab, setMobilePosTab] = useState<'menu' | 'cart'>('menu');

  if (loading) return <div className="p-8 text-center"><Icon icon={Icons.spinner} className="animate-spin mx-auto text-orange-500 mb-2" size="lg" />Cargando...</div>;

  const totalCartItems = cart.reduce((acc, item) => acc + item.quantity, 0);
  const cartSubtotalPreview = cart.reduce((acc, item) => acc + item.price * item.quantity, 0);

  return (
    <div className="flex flex-col md:flex-row gap-2 md:gap-6 md:h-[calc(100vh-140px)] md:min-h-[480px]">
      {/* Switcher móvil rápido: Menú vs Pedido */}
      <div className="grid grid-cols-2 gap-1.5 md:hidden bg-gray-100 p-1 rounded-xl shrink-0">
        <button
          type="button"
          onClick={() => setMobilePosTab('menu')}
          className={`py-2 px-2 rounded-lg text-xs font-bold transition ${
            mobilePosTab === 'menu'
              ? 'bg-orange-600 text-white shadow'
              : 'bg-white text-gray-700 border border-gray-200'
          }`}
        >
          Menú
        </button>
        <button
          type="button"
          onClick={() => setMobilePosTab('cart')}
          className={`py-2 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 ${
            mobilePosTab === 'cart'
              ? 'bg-orange-600 text-white shadow'
              : 'bg-white text-gray-700 border border-gray-200'
          }`}
        >
          <span>Pedido</span>
          {totalCartItems > 0 && (
            <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-black ${
              mobilePosTab === 'cart' ? 'bg-white text-orange-600' : 'bg-orange-600 text-white'
            }`}>
              {totalCartItems} · ${cartSubtotalPreview.toLocaleString('es-CL')}
            </span>
          )}
        </button>
      </div>

      {/* Catálogo */}
      <div className={`${mobilePosTab === 'menu' ? 'flex' : 'hidden'} md:flex md:flex-1 md:min-h-0 flex-col bg-white rounded-lg shadow-sm border overflow-hidden`}>
        {/* Búsqueda */}
        <div className="p-2 sm:p-3 border-b bg-white">
          <div className="relative">
            <input
              type="text"
              placeholder="Buscar producto..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-8 py-1.5 rounded-lg border border-gray-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400">
              <Icon icon={Icons.search} size="sm" />
            </span>
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 font-bold text-xs"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Categories */}
        <div className="flex overflow-x-auto gap-1.5 p-2 border-b bg-gray-50 hide-scrollbar">
          <button
            onClick={() => setSelectedCategory(null)}
            className={`px-2.5 py-1 rounded-full whitespace-nowrap text-xs font-semibold transition-colors ${
              selectedCategory === null
                ? 'bg-orange-500 text-white shadow-sm'
                : 'bg-white text-gray-700 hover:bg-orange-50 border border-gray-200'
            }`}
          >
            Todos ({products.length})
          </button>
          {categories.map(cat => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-2.5 py-1 rounded-full whitespace-nowrap text-xs font-medium transition-colors ${
                selectedCategory === cat.id 
                  ? 'bg-orange-500 text-white shadow-sm' 
                  : 'bg-white text-gray-600 border hover:bg-orange-50'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
        
        {/* Barra rápida móvil directa desde el Menú (menos clicks) */}
        {cart.length > 0 && (
          <div className="md:hidden border-b bg-orange-50/60 p-2 shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="truncate text-gray-700 font-medium flex-1">
                {cart.map(i => `${i.quantity}x ${i.name}`).join(' · ')}
              </div>
              <span className="font-black text-orange-600 shrink-0 text-sm">
                ${cartSubtotalPreview.toLocaleString('es-CL')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMobilePosTab('cart')}
                className="py-2 px-3 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs"
              >
                Ver / Editar ({totalCartItems})
              </button>
              {deliveryType === 'dine_in' ? (
                <button
                  type="button"
                  onClick={handleSendWithoutPayment}
                  disabled={submitting}
                  className="py-2 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs disabled:opacity-50"
                >
                  Enviar a Cocina
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setMobilePosTab('cart')}
                  className="py-2 px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white font-bold text-xs"
                >
                  Cobrar Ahora
                </button>
              )}
            </div>
          </div>
        )}

        {/* Products Grid (Listado compacto en móvil, tarjetas en escritorio) */}
        <div className="md:flex-1 md:overflow-y-auto p-2 sm:p-4 bg-gray-100">
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-4">
            {filteredProducts.map(product => {
              const inCartQty = cart.find(i => i.id === product.id)?.quantity || 0;
              return (
              <div 
                key={product.id}
                onClick={() => addToCart(product)}
                className={`relative bg-white rounded-lg shadow-sm hover:shadow-md border overflow-hidden cursor-pointer flex flex-row-reverse md:flex-col items-center md:items-stretch p-2 md:p-0 gap-2.5 md:gap-0 active:scale-[0.98] transition-transform ${
                  inCartQty > 0 ? 'border-orange-500 ring-1 ring-orange-400 bg-orange-50/20 md:bg-white' : 'border-gray-200 md:border-gray-100'
                }`}
              >
                {inCartQty > 0 && (
                  <span className="absolute top-1.5 right-1.5 z-10 bg-orange-600 text-white text-xs font-black min-w-[22px] h-5.5 px-1.5 rounded-full flex items-center justify-center shadow">
                    {inCartQty}
                  </span>
                )}
                <div className="w-11 h-11 md:w-full md:h-auto md:aspect-square rounded-lg md:rounded-none bg-gray-50 flex items-center justify-center p-1 md:p-4 shrink-0 overflow-hidden">
                  {product.image_url ? (
                    <img src={product.image_url} alt={product.name} className="w-full h-full object-cover md:object-contain rounded md:rounded-none" />
                  ) : (
                    <Icon icon={Icons.image} className="w-7 h-7 md:w-12 md:h-12 text-gray-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0 md:p-3 md:border-t md:bg-white flex flex-col justify-between">
                  <span className="font-bold text-gray-900 text-[13px] md:text-sm leading-snug line-clamp-2">{product.name}</span>
                  <span className="text-orange-600 font-extrabold text-[13px] md:text-sm mt-0.5 md:mt-1">${product.price.toLocaleString('es-CL')}</span>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Carrito y Formulario */}
      <div className={`${mobilePosTab === 'cart' ? 'flex' : 'hidden'} md:flex md:flex-none md:min-h-0 w-full md:w-[480px] lg:w-[540px] xl:w-[580px] bg-white rounded-lg shadow-sm border flex-col flex-shrink-0`}>
        <div className="hidden md:flex p-4 border-b bg-gray-50 justify-between items-center">
          <h2 className="font-bold text-lg text-gray-800">Nuevo Pedido</h2>
          <span className="bg-orange-100 text-orange-800 text-xs font-bold px-2 py-1 rounded-full">{cart.length} items</span>
        </div>

        {posToast && (
          <div
            className={`mx-4 mt-3 px-3.5 py-2.5 rounded-xl text-xs font-bold border ${
              posToast.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-900 border-amber-300'
            }`}
          >
            {posToast.text}
          </div>
        )}

        <div className="md:flex-1 md:overflow-y-auto p-3 md:p-4">
          {/* Opciones de pedido */}
          <div className="space-y-3 md:space-y-4 mb-4 md:mb-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-gray-100 p-1.5 rounded-xl">
              <button 
                className={`py-2 px-2 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap ${deliveryType === 'to_go' ? 'bg-white shadow text-orange-600' : 'text-gray-600'}`}
                onClick={() => setDeliveryType('to_go')}
              >
                Para Llevar
              </button>
              <button 
                className={`py-2 px-2 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap ${deliveryType === 'pickup' ? 'bg-white shadow text-orange-600' : 'text-gray-600'}`}
                onClick={() => setDeliveryType('pickup')}
              >
                Retiro
              </button>
              <button 
                className={`py-2 px-2 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap ${deliveryType === 'delivery' ? 'bg-white shadow text-orange-600' : 'text-gray-600'}`}
                onClick={() => setDeliveryType('delivery')}
              >
                Delivery
              </button>
              <button 
                className={`py-2 px-2 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap ${deliveryType === 'dine_in' ? 'bg-white shadow text-orange-600' : 'text-gray-600'}`}
                onClick={() => setDeliveryType('dine_in')}
              >
                Mesa
              </button>
            </div>

            {deliveryType === 'dine_in' && (
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Seleccionar Mesa</label>
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                  {tables.map((t) => {
                    const selected = selectedTableId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTableId(t.id)}
                        className={`py-2 px-1 rounded-lg text-xs font-bold border transition ${
                          selected
                            ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                            : t.status === 'occupied'
                              ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                              : 'bg-white text-gray-800 border-gray-200 hover:border-orange-400'
                        }`}
                      >
                        Mesa {t.number}
                      </button>
                    );
                  })}
                  {tables.length === 0 && (
                    <span className="col-span-full text-xs text-gray-500">No hay mesas configuradas.</span>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Cliente {deliveryType === 'dine_in' && <span className="text-gray-400 font-normal">(opcional)</span>}
                </label>
                <input 
                  type="text" 
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  className="w-full border rounded px-2.5 py-1.5 text-sm focus:ring-1 focus:ring-orange-500 outline-none" 
                  placeholder="Nombre..."
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  WhatsApp / Teléfono {deliveryType === 'dine_in' && <span className="text-gray-400 font-normal">(opcional)</span>}
                </label>
                <div className="flex gap-2">
                  <input 
                    type="tel"
                    inputMode="numeric"
                    maxLength={12}
                    value={customerPhone}
                    onChange={e => {
                      const cleaned = e.target.value.replace(/(?!^\+)[^\d]/g, '').slice(0, 12);
                      setCustomerPhone(cleaned);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        if (customerHistory) setShowCustomerHistory(true);
                        else handleSearchCustomer();
                      }
                    }}
                    className="w-full border rounded px-2.5 py-1.5 text-sm focus:ring-1 focus:ring-orange-500 outline-none" 
                    placeholder="Ej. 987654321"
                  />
                  <button
                    onClick={handleSearchCustomer}
                    disabled={isSearchingCustomer || !customerPhone}
                    className="bg-gray-100 hover:bg-gray-200 border rounded px-3 flex items-center justify-center transition-colors disabled:opacity-50"
                    title="Buscar cliente"
                  >
                    {isSearchingCustomer ? (
                      <Icon icon={Icons.spinner} size="sm" className="animate-spin text-gray-500" />
                    ) : (
                      <Icon icon={Icons.search} size="sm" className="text-gray-600" />
                    )}
                  </button>
                </div>
                {customerHistory && (
                  <button 
                    onClick={() => setShowCustomerHistory(true)}
                    className="mt-2 w-full bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 font-bold py-2 px-3 rounded text-xs flex justify-between items-center transition-colors shadow-sm animate-pulse-once"
                  >
                    <span className="flex items-center gap-1">
                      <Icon icon={Icons.history} size="sm" />
                      Historial del Cliente
                    </span>
                    <span className="bg-blue-600 text-white py-0.5 px-2 rounded-full">
                      {customerHistory.total_orders}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {deliveryType === 'delivery' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDeliveryMapModal(true)}
                    className="flex-1 min-w-[160px] py-2 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs sm:text-sm shadow-sm transition"
                  >
                    {deliveryAddress ? 'Ubicar en Mapa' : 'Seleccionar en Mapa'}
                  </button>
                  {(deliveryLat && deliveryLng) || deliveryAddress ? (
                    <a
                      href={
                        deliveryLat && deliveryLng
                          ? `https://www.google.com/maps/dir/?api=1&destination=${deliveryLat},${deliveryLng}`
                          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(deliveryAddress)}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm transition"
                      title="Abrir en Google Maps"
                    >
                      Google Maps
                    </a>
                  ) : null}
                </div>

                {/* Formulario editable directo si el mapa no ubica la dirección */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-gray-50 p-2.5 rounded-lg border border-gray-200">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-gray-600 mb-1">
                      Dirección de Entrega (editable directo)
                    </label>
                    <input
                      type="text"
                      value={deliveryAddress}
                      onChange={(e) => {
                        setDeliveryAddress(e.target.value);
                        if (e.target.value.trim().length >= 3) {
                          setIsDeliveryValid(true);
                        }
                      }}
                      placeholder="Ej: Av. Quilín 6957, Peñalolén..."
                      className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs sm:text-sm bg-white focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 mb-1">
                      Tarifa Delivery ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={deliveryFee}
                      onChange={(e) => setDeliveryFee(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs sm:text-sm bg-white focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />
                  </div>
                </div>

                {showDeliveryMapModal && (
                  <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
                      <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
                        <div>
                          <h3 className="text-lg font-black text-gray-900">Seleccionar Dirección de Delivery</h3>
                          <p className="text-xs text-gray-500">Busca la calle o haz clic en el mapa para calcular la tarifa automáticamente.</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowDeliveryMapModal(false)}
                          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition"
                        >
                          Confirmar
                        </button>
                      </div>
                      <div className="p-5 overflow-y-auto">
                        <DeliveryMap
                          onLocationSelect={(lat, lng, _dist, fee, addr) => {
                            setDeliveryLat(lat);
                            setDeliveryLng(lng);
                            setDeliveryFee(fee);
                            setDeliveryAddress(addr);
                            const numMatch = String(addr || '').match(/\b\d{1,6}\b/);
                            if (numMatch) setDeliveryStreetNumber(numMatch[0]);
                          }}
                          onValidityChange={setIsDeliveryValid}
                        />
                      </div>
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Dirección del Mapa (Solo lectura)</label>
                  <input 
                    type="text" 
                    value={deliveryAddress}
                    readOnly
                    className="w-full border rounded p-2 text-sm bg-gray-50 outline-none text-gray-700" 
                    placeholder="La dirección aparecerá aquí..."
                  />
                </div>
                
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Nº de Casa / Edificio</label>
                    <input 
                      type="text" 
                      value={deliveryStreetNumber}
                      onChange={e => setDeliveryStreetNumber(e.target.value)}
                      className="w-full border rounded p-2 text-sm focus:ring-1 focus:ring-orange-500 outline-none" 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Tipo</label>
                    <select
                      value={deliveryPropertyType}
                      onChange={e => setDeliveryPropertyType(e.target.value)}
                      className="w-full border rounded p-2 text-sm focus:ring-1 focus:ring-orange-500 outline-none" 
                    >
                      <option value="house">Casa</option>
                      <option value="apartment">Departamento / Oficina</option>
                    </select>
                  </div>
                  {deliveryPropertyType !== 'house' && (
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Nº Depto / Oficina</label>
                      <input 
                        type="text" 
                        value={deliveryApartmentNumber}
                        onChange={e => setDeliveryApartmentNumber(e.target.value)}
                        className="w-full border rounded p-2 text-sm focus:ring-1 focus:ring-orange-500 outline-none" 
                      />
                    </div>
                  )}
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Referencias extra</label>
                    <input 
                      type="text" 
                      value={deliveryReferences}
                      onChange={e => setDeliveryReferences(e.target.value)}
                      className="w-full border rounded p-2 text-sm focus:ring-1 focus:ring-orange-500 outline-none" 
                      placeholder="Portón negro, dejar en conserjería..."
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Nota del Pedido (Para Cocina)</label>
              <textarea 
                value={notes}
                onChange={e => setNotes(e.target.value)}
                className="w-full border rounded p-2 text-sm focus:ring-1 focus:ring-orange-500 outline-none resize-none h-16" 
                placeholder="Sin ají, extra salsa..."
              />
            </div>
          </div>

          {/* Cart Items */}
          <div className="border-t pt-4">
            <h3 className="font-bold text-gray-700 mb-3">Detalle</h3>
            {cart.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-4">Agrega productos del catálogo</p>
            ) : (
              <div className="space-y-2">
                {cart.map(item => (
                  <div key={item.id} className="flex flex-col bg-gray-50 p-2 rounded-lg border border-gray-200">
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-xs text-gray-900 leading-snug">{item.name}</div>
                        <div className="text-orange-600 text-[11px] mt-0.5">
                          <span className="text-gray-500 font-medium">${item.price.toLocaleString('es-CL')} x {item.quantity}</span> 
                          <span className="font-bold ml-1">= ${(item.price * item.quantity).toLocaleString('es-CL')}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 bg-white rounded border border-gray-200 shrink-0">
                        <button onClick={() => updateQuantity(item.id, -1)} className="px-2 py-1 text-gray-600 hover:bg-gray-100 rounded-l">-</button>
                        <span className="text-sm font-bold min-w-[20px] text-center">{item.quantity}</span>
                        <button onClick={() => updateQuantity(item.id, 1)} className="px-2 py-1 text-gray-600 hover:bg-gray-100 rounded-r">+</button>
                      </div>
                    </div>
                    <div className="mt-2">
                      <input
                        type="text"
                        placeholder="Nota (ej. sin sal)"
                        value={item.notes || ''}
                        onChange={(e) => updateItemNotes(item.id, e.target.value)}
                        className="w-full text-xs px-2 py-1 border border-gray-200 rounded focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer con Totales y Botón */}
        <div className="p-4 border-t bg-gray-50">
          <div className="space-y-2 mb-4">
            <div className="flex justify-between text-sm text-gray-600">
              <span>Subtotal:</span>
              <span>${subtotal.toLocaleString('es-CL')}</span>
            </div>
            {deliveryType === 'delivery' && (
              <div className="flex justify-between text-sm text-orange-600">
                <span>Delivery:</span>
                <span>${Number(deliveryFee).toLocaleString('es-CL')}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-bold text-gray-800 pt-2 border-t">
              <span>Total:</span>
              <span>${total.toLocaleString('es-CL')}</span>
            </div>
          </div>
          
          {deliveryType === 'dine_in' ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleSendWithoutPayment}
                disabled={submitting}
                className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-2.5 sm:py-3 px-2 sm:px-3 rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 text-xs sm:text-sm"
              >
                Enviar a Cocina
              </button>
              <button
                type="button"
                onClick={handleOpenPayment}
                disabled={submitting}
                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-2.5 sm:py-3 px-2 sm:px-3 rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 text-xs sm:text-sm"
              >
                <Icon icon={Icons.check} className="w-4 h-4" />
                Cobrar Ahora
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (cart.length === 0) {
                  showToast('warning', 'Agrega al menos 1 producto del catálogo antes de cobrar.');
                  return;
                }
                if (deliveryType === 'delivery' && (!deliveryAddress || !isDeliveryValid)) {
                  showToast('warning', 'Selecciona una dirección válida en el mapa para Delivery.');
                  return;
                }
                handleOpenPayment();
              }}
              disabled={submitting}
              className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Icon icon={Icons.check} className="w-5 h-5" />
              Cobrar y Enviar a Cocina
            </button>
          )}
        </div>
      </div>

      {/* Customer History Modal */}
      {showCustomerHistory && customerHistory && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[80vh]">
            <div className="bg-gray-50 p-4 border-b flex justify-between items-center">
              <div>
                <h3 className="font-bold text-lg text-gray-800">Historial de {customerHistory.name || 'Cliente'}</h3>
                <p className="text-sm text-gray-500">{customerPhone} • {customerHistory.total_orders} pedidos en total</p>
              </div>
              <button onClick={() => setShowCustomerHistory(false)} className="text-gray-500 hover:text-gray-700">
                <Icon icon={Icons.close} />
              </button>
            </div>
            
            <div className="p-4 overflow-y-auto flex-1 bg-gray-50 space-y-4">
              {customerHistory.history.map((order: any) => (
                <div key={order.id} className="bg-white p-4 rounded-lg shadow-sm border border-gray-100">
                  <div className="flex justify-between items-start mb-3 border-b pb-2">
                    <div>
                      <span className="font-bold text-gray-700">Pedido #{order.order_number}</span>
                      <p className="text-xs text-gray-500 mt-1">
                        {new Date(order.created_at).toLocaleString('es-CL')}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <span className="font-bold text-orange-600">${Number(order.total).toLocaleString()}</span>
                      <button 
                        onClick={() => handleRepeatOrder(order)}
                        className="bg-orange-100 hover:bg-orange-200 text-orange-700 px-3 py-1 text-xs font-bold rounded flex items-center gap-1 transition-colors"
                      >
                        <Icon icon={Icons.refresh} size="sm" />
                        Repetir Pedido
                      </button>
                    </div>
                  </div>
                  <ul className="space-y-1">
                    {order.order_items.map((item: any) => (
                      <li key={item.id} className="text-sm text-gray-700 flex justify-between">
                        <span><span className="font-bold text-gray-500">{item.quantity}x</span> {item.product?.name || item.product_name}</span>
                      </li>
                    ))}
                  </ul>
                  {order.delivery_type === 'delivery' && order.delivery_address && (
                    <div className="mt-3 text-xs text-gray-500 bg-gray-50 p-2 rounded flex items-start gap-1">
                      <Icon icon={Icons.location} size="sm" className="mt-0.5 flex-shrink-0" />
                      <span>{order.delivery_address} {order.delivery_street_number ? `#${order.delivery_street_number}` : ''}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="bg-gray-50 p-4 border-b flex justify-between items-center">
              <h3 className="font-bold text-lg text-gray-800">Registrar Pago</h3>
              <button onClick={() => setShowPaymentModal(false)} className="text-gray-500 hover:text-gray-700">
                <Icon icon={Icons.close} />
              </button>
            </div>
            
            <div className="p-6 space-y-6 overflow-y-auto max-h-[80vh]">
              <div className="flex justify-between items-center text-lg text-gray-600">
                <span>Subtotal:</span>
                <span className="font-bold">${Number(total).toLocaleString('es-CL')}</span>
              </div>

              {/* Tip Selection */}
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center text-lg text-gray-600">
                  <span>Propina:</span>
                  <div className="text-right">
                    <span className="font-bold text-orange-500">${computedTip.toLocaleString('es-CL')}</span>
                  </div>
                </div>
                <div className="flex gap-2 justify-end items-center">
                  <button 
                    onClick={() => { setTipType('percent'); setTipInput('0'); }}
                    className={`px-3 py-1 text-sm rounded border ${Number(tipInput) === 0 ? 'bg-orange-500 text-white border-orange-500' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                  >
                    0%
                  </button>
                  <button 
                    onClick={() => { setTipType('percent'); setTipInput('10'); }}
                    className={`px-3 py-1 text-sm rounded border ${tipType === 'percent' && tipInput === '10' ? 'bg-orange-500 text-white border-orange-500' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                  >
                    10%
                  </button>
                </div>
              </div>

              <div className="flex justify-between items-center text-2xl text-gray-900 font-black border-t pt-4 border-b pb-4">
                <span>Total a Cobrar:</span>
                <span>${finalTotal.toLocaleString('es-CL')}</span>
              </div>

              {/* Payment Method Selector */}
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">Método de Pago</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => setPaymentMethod('cash')}
                    className={`py-3 flex flex-col items-center justify-center rounded-lg border-2 transition-colors ${paymentMethod === 'cash' ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                  >
                    <Icon icon={Icons.wallet} size="lg" className="mb-1" />
                    <span className="font-bold text-sm">Efectivo</span>
                  </button>
                  <button
                    onClick={() => setPaymentMethod('card_transbank')}
                    className={`py-3 flex flex-col items-center justify-center rounded-lg border-2 transition-colors ${paymentMethod === 'card_transbank' ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                  >
                    <Icon icon={Icons.card} size="lg" className="mb-1" />
                    <span className="font-bold text-sm">Tarjeta</span>
                  </button>
                  <button
                    onClick={() => setPaymentMethod('mixed')}
                    className={`py-3 flex flex-col items-center justify-center rounded-lg border-2 transition-colors ${paymentMethod === 'mixed' ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                  >
                    <Icon icon={Icons.list} size="lg" className="mb-1" />
                    <span className="font-bold text-sm">Mixto</span>
                  </button>
                </div>
              </div>

              {/* Cash Payment Inputs */}
              {paymentMethod === 'cash' && (
                <div className="space-y-3 bg-gray-50 p-4 rounded-lg border border-gray-200">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Monto Entregado por Cliente</label>
                    <input
                      type="number"
                      value={cashReceived}
                      onChange={e => setCashReceived(e.target.value)}
                      className="w-full px-3 py-3 border rounded-md focus:ring-2 focus:ring-orange-500 font-bold text-lg"
                      placeholder={`Ej: ${finalTotal + 5000}`}
                    />
                  </div>
                  {(Number(cashReceived) || 0) > finalTotal && (
                    <div className="flex justify-between items-center text-xl text-green-700 font-black pt-2 border-t border-green-200">
                      <span>Vuelto a entregar:</span>
                      <span>${(Number(cashReceived) - finalTotal).toLocaleString('es-CL')}</span>
                    </div>
                  )}
                  {(Number(cashReceived) || 0) > 0 && (Number(cashReceived) || 0) < finalTotal && (
                    <div className="text-red-500 font-bold text-sm">
                      Faltan ${(finalTotal - Number(cashReceived)).toLocaleString('es-CL')}
                    </div>
                  )}
                </div>
              )}

              {/* Mixed Payment Inputs */}
              {paymentMethod === 'mixed' && (
                <div className="space-y-3 bg-gray-50 p-4 rounded-lg border border-gray-200">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Monto en Efectivo</label>
                    <input
                      type="number"
                      value={mixedCash}
                      onChange={e => {
                        setMixedCash(e.target.value);
                        const remainder = finalTotal - (Number(e.target.value) || 0);
                        if (remainder > 0) setMixedCard(remainder.toString());
                      }}
                      className="w-full px-3 py-2 border rounded-md focus:ring-2 focus:ring-orange-500"
                      placeholder="Ej: 5000"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Monto en Tarjeta</label>
                    <input
                      type="number"
                      value={mixedCard}
                      onChange={e => setMixedCard(e.target.value)}
                      className="w-full px-3 py-2 border rounded-md focus:ring-2 focus:ring-orange-500"
                      placeholder="Ej: 10000"
                    />
                  </div>
                </div>
              )}

              <button
                onClick={handleProcessOrderAndPayment}
                disabled={
                  submitting || 
                  (paymentMethod === 'mixed' && ((Number(mixedCash) || 0) + (Number(mixedCard) || 0) < finalTotal)) ||
                  (paymentMethod === 'cash' && (Number(cashReceived) || 0) > 0 && (Number(cashReceived) || 0) < finalTotal)
                }
                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                {submitting ? (
                  <Icon icon={Icons.refresh} className="animate-spin w-5 h-5" />
                ) : (
                  <Icon icon={Icons.check} className="w-5 h-5" />
                )}
                {submitting ? 'Procesando Pago y Orden...' : 'Confirmar y Enviar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
