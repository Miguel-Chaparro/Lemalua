import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useCatalog } from '../context/CatalogContext';
import LoadingSpinner from './LoadingSpinner';
import { formatCOP } from '../utils/formatPrice';

const UNCATEGORIZED_ID = '__otros__';

function getDisplayPrice(product, isMesaMode) {
  if (!product) return 0;
  if (isMesaMode) {
    const mesa = Number(product.precio_mesa);
    if (mesa > 0) return mesa;
    const mesaField = Number(product.precio_venta_mesa);
    if (mesaField > 0) return mesaField;
  }
  return Number(product.precio_venta_base) || 0;
}

export default function Catalog({ onSelectProduct }) {
  const { addToCart } = useCart();
  const {
    categories: domCategories,
    products: domProducts,
    isLoadingInitial,
    searchQuery,
    setSearchQuery,
  } = useCatalog();
  const [searchParams] = useSearchParams();
  const isMesaMode = String(searchParams.get('modo') || '').trim().toLowerCase() === 'mesa';
  const rockolaToken = (searchParams.get('rockola') || '').trim();

  const [mesaCategories, setMesaCategories] = useState([]);
  const [mesaProducts, setMesaProducts] = useState([]);
  const [isLoadingMesa, setIsLoadingMesa] = useState(false);

  const [activeCategory, setActiveCategory] = useState('');
  const [sortBy, setSortBy] = useState('relevancia');
  const [addedProductIds, setAddedProductIds] = useState({});
  // searchQuery vive en CatalogContext para ser controlado también desde Navbar

  const sectionRefs = useRef({});
  const mobileCatsRef = useRef(null);
  const mobileCatBtnRefs = useRef({});
  const isClickScrollingRef = useRef(false);
  const clickScrollTimeoutRef = useRef(null);

  // Cargar catálogo especial para mesa (incluye inventario_interno y precio_venta_mesa)
  useEffect(() => {
    if (!isMesaMode) return undefined;
    let cancelled = false;

    const enrichMesaProducts = (productList, categoryList) => {
      const catMap = new Map(categoryList.map((c) => [Number(c.id), c.nombre]));
      return productList.map((p) => ({
        ...p,
        categoria_nombre: p.categoria_nombre || catMap.get(Number(p.categoria_id)) || 'Otros productos',
      }));
    };

    const loadMesaCatalog = async () => {
      try {
        setIsLoadingMesa(true);
        const [catRes, prodRes] = await Promise.all([
          fetch('https://billing.dommatos.com/api/public/categorias?empresa_host=lemalua.com&modo=mesa'),
          fetch('https://billing.dommatos.com/api/public/productos?page=1&limit=100&empresa_host=lemalua.com&modo=mesa'),
        ]);
        const [catData, prodData] = await Promise.all([catRes.json(), prodRes.json()]);

        const loadedCats = catData?.success && Array.isArray(catData.data) ? catData.data : [];
        let allProds =
          prodData?.success && Array.isArray(prodData.data)
            ? enrichMesaProducts(prodData.data, loadedCats)
            : [];
        const totalPages = prodData?.pagination?.totalPages || 1;

        if (!cancelled) {
          setMesaCategories(loadedCats);
          setMesaProducts(allProds);
          setIsLoadingMesa(false);
        }

        if (totalPages > 1 && !cancelled) {
          for (let page = 2; page <= totalPages; page++) {
            if (cancelled) break;
            const res = await fetch(
              `https://billing.dommatos.com/api/public/productos?page=${page}&limit=100&empresa_host=lemalua.com&modo=mesa`
            );
            const data = await res.json();
            if (data?.success && Array.isArray(data.data) && !cancelled) {
              allProds = [...allProds, ...enrichMesaProducts(data.data, loadedCats)];
              setMesaProducts([...allProds]);
            }
          }
        }
      } catch (err) {
        console.error('Error fetching mesa catalog data:', err);
        if (!cancelled) {
          setIsLoadingMesa(false);
        }
      }
    };

    loadMesaCatalog();
    return () => {
      cancelled = true;
    };
  }, [isMesaMode]);

  useEffect(() => {
    setActiveCategory('');
  }, [isMesaMode]);

  const categories = isMesaMode ? mesaCategories : domCategories;
  const products = isMesaMode ? mesaProducts : domProducts;
  const isLoading = isMesaMode ? isLoadingMesa : isLoadingInitial;

  // Filtrar categorías que tienen productos y agrupar productos sin categoría (p.ej. inventario interno)
  const { visibleCategories, categoryIdSet } = useMemo(() => {
    const knownCatIds = new Set(categories.map((c) => Number(c.id)));
    if (products.length === 0) {
      return { visibleCategories: categories, categoryIdSet: knownCatIds };
    }
    const withProducts = categories.filter((cat) =>
      products.some((p) => Number(p.categoria_id) === Number(cat.id))
    );
    const hasUncategorized = products.some(
      (p) => !p.categoria_id || !knownCatIds.has(Number(p.categoria_id))
    );
    const baseList = withProducts.length > 0 ? [...withProducts] : [...categories];
    if (hasUncategorized) {
      baseList.push({
        id: UNCATEGORIZED_ID,
        nombre: 'Otros productos',
        descripcion: 'Productos adicionales disponibles en mesa y barra',
      });
    }
    return { visibleCategories: baseList, categoryIdSet: knownCatIds };
  }, [categories, products]);

  // Inicializar categoría activa cuando se carguen
  useEffect(() => {
    if (visibleCategories.length > 0 && !activeCategory) {
      setActiveCategory(visibleCategories[0].id.toString());
    }
  }, [visibleCategories, activeCategory]);

  // ── Scroll-Spy para seleccionar automáticamente la categoría activa al hacer scroll ──
  useEffect(() => {
    if (isLoading || searchQuery || visibleCategories.length === 0) return;

    let ticking = false;

    const updateActiveCategory = () => {
      ticking = false;
      if (isClickScrollingRef.current) return;

      const orderedSections = visibleCategories
        .map((cat) => ({
          id: cat.id.toString(),
          el: sectionRefs.current[cat.id],
        }))
        .filter((item) => Boolean(item.el));

      if (orderedSections.length === 0) return;

      const viewportHeight = window.innerHeight;
      const isMobile = window.innerWidth < 1024;
      // Línea de referencia en el viewport (debajo del navbar + barra sticky)
      const viewportPivot = isMobile
        ? Math.min(260, viewportHeight * 0.35)
        : Math.min(320, viewportHeight * 0.38);

      let selectedId = orderedSections[0].id;

      // 1. Seleccionar la última sección cuyo encabezado haya cruzado la línea de lectura
      for (const { id, el } of orderedSections) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= viewportPivot) {
          selectedId = id;
        } else {
          break;
        }
      }

      // 2. Si el usuario ya bajó hasta el final del catálogo (la última sección ya cabe entera en pantalla),
      // aseguramos que las últimas categorías cortas también se seleccionen al llegar a ellas.
      if (window.scrollY > 60) {
        const lastSection = orderedSections[orderedSections.length - 1];
        const lastRect = lastSection.el.getBoundingClientRect();
        if (lastRect.bottom <= viewportHeight - 20) {
          for (const { id, el } of orderedSections) {
            const rect = el.getBoundingClientRect();
            if (rect.top < viewportHeight * 0.68 && rect.bottom <= viewportHeight - 10) {
              selectedId = id;
            }
          }
        }
      }

      setActiveCategory((prev) => (prev !== selectedId ? selectedId : prev));
    };

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(updateActiveCategory);
        ticking = true;
      }
    };

    // Ejecutar cálculo inicial una vez montadas las secciones
    updateActiveCategory();

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [isLoading, visibleCategories, products.length, searchQuery]);

  // ── Auto-scroll horizontal de la barra mobile para centrar la categoría activa ──
  // Usamos container.scrollTo en lugar de scrollIntoView para no interrumpir el scroll vertical
  useEffect(() => {
    if (!activeCategory || !mobileCatsRef.current) return;
    const container = mobileCatsRef.current;
    const activeBtn = mobileCatBtnRefs.current[activeCategory];
    if (!activeBtn) return;

    const targetLeft =
      activeBtn.offsetLeft - container.clientWidth / 2 + activeBtn.clientWidth / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  }, [activeCategory]);

  const handleCategoryClick = (categoryId, e) => {
    e.preventDefault();
    const catIdStr = categoryId.toString();
    setActiveCategory(catIdStr);
    setSearchQuery(''); // Limpiar búsqueda si se hace click en una categoría

    // Bloquear temporalmente el scroll-spy mientras ocurre el desplazamiento suave
    isClickScrollingRef.current = true;
    if (clickScrollTimeoutRef.current) {
      clearTimeout(clickScrollTimeoutRef.current);
    }
    clickScrollTimeoutRef.current = setTimeout(() => {
      isClickScrollingRef.current = false;
    }, 850);

    // Esperar un frame por si estaba activa una búsqueda y las secciones se acaban de montar
    requestAnimationFrame(() => {
      const targetRef = sectionRefs.current[categoryId];
      if (targetRef) {
        const isMobile = window.innerWidth < 1024;
        const offset = isMobile ? 165 : 110;
        const targetPosition =
          targetRef.getBoundingClientRect().top + window.scrollY - offset;
        window.scrollTo({
          top: Math.max(0, targetPosition),
          behavior: 'smooth',
        });
      }
    });
  };

  const handleAddToCartWithFeedback = (product, e) => {
    e.stopPropagation();
    addToCart(product);
    
    setAddedProductIds((prev) => ({ ...prev, [product.id]: true }));
    setTimeout(() => {
      setAddedProductIds((prev) => ({ ...prev, [product.id]: false }));
    }, 2000);
  };

  const handleSelectProduct = (product) => {
    if (!onSelectProduct) return;
    onSelectProduct({
      ...product,
      price: getDisplayPrice(product, isMesaMode),
      _mesaMode: isMesaMode,
      _rockolaToken: rockolaToken,
    });
  };

  // Normaliza texto: elimina tildes/acentos para búsqueda flexible
  const normalize = (str) =>
    str ? str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : '';

  // Filtrado general de búsqueda con soporte de tildes
  const getFilteredProducts = () => {
    if (!searchQuery) return products;
    const query = normalize(searchQuery);
    return products.filter(p =>
      normalize(p.nombre).includes(query) ||
      normalize(p.marca).includes(query) ||
      normalize(p.descripcion).includes(query) ||
      normalize(p.categoria_nombre).includes(query)
    );
  };

  // Obtener y ordenar productos dinámicamente
  const getSortedProducts = (productList) => {
    if (sortBy === 'price-asc') {
      return [...productList].sort((a, b) => getDisplayPrice(a, isMesaMode) - getDisplayPrice(b, isMesaMode));
    }
    if (sortBy === 'price-desc') {
      return [...productList].sort((a, b) => getDisplayPrice(b, isMesaMode) - getDisplayPrice(a, isMesaMode));
    }
    return productList;
  };

  if (isLoading) {
    return (
      <div className="pt-24">
        <LoadingSpinner message={isMesaMode ? 'Cargando la carta de mesa...' : 'Cargando el catálogo completo...'} />
      </div>
    );
  }

  const searchedProducts = searchQuery ? getSortedProducts(getFilteredProducts()) : [];

  return (
    <>
      {/* Hero Section / Header */}
      <header className="px-4 md:px-margin-desktop max-w-container-max mx-auto py-12 md:py-20 border-b border-outline-variant/10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-2xl">
            {isMesaMode && (
              <span className="inline-block mb-3 px-3 py-1 rounded-full text-[11px] font-semibold uppercase tracking-widest bg-secondary/15 text-secondary border border-secondary/40">
                Carta en Mesa · Precios en el local
              </span>
            )}
            <h1 className="font-display-lg text-display-lg-mobile md:text-display-lg mb-6">
              {isMesaMode ? 'Nuestra Carta' : 'La Colección'}
            </h1>
            <p className="font-body-lg text-body-lg text-on-surface-variant italic">
              {isMesaMode
                ? 'Carta completa de mesa, licores, tragos e insumos disponibles en el local con valores para consumo en mesa.'
                : 'Una curaduría exhaustiva para el paladar exigente. Desde whiskies de malta única hasta ediciones raras recolectadas en los rincones más profundos del mundo.'}
            </p>
          </div>
          {isMesaMode && rockolaToken && (
            <Link
              to={`/musica/${encodeURIComponent(rockolaToken)}`}
              className="inline-flex items-center gap-2 self-start md:self-auto px-5 py-3 rounded-xl bg-secondary text-on-secondary font-semibold text-sm hover:opacity-90 transition shrink-0"
            >
              <span>← Volver a la Rockola</span>
            </Link>
          )}
        </div>
      </header>

      {/* ── MOBILE STICKY CATEGORY BAR ── */}
      <div className="lg:hidden sticky top-[68px] z-30 bg-background/95 backdrop-blur-md border-b border-outline-variant/15 shadow-lg shadow-background/50">
        {isMesaMode && rockolaToken && (
          <div className="px-4 pt-2 flex items-center justify-between gap-2 text-xs">
            <Link
              to={`/musica/${encodeURIComponent(rockolaToken)}`}
              className="inline-flex items-center gap-1.5 text-secondary font-semibold hover:underline"
            >
              ← Volver a la Rockola
            </Link>
            <span className="text-[11px] text-on-surface-variant">Precios en mesa</span>
          </div>
        )}
        <div
          ref={mobileCatsRef}
          className="flex items-center gap-2 px-4 py-3 overflow-x-auto scrollbar-none"
        >
          {visibleCategories.map((cat) => {
            const isHighlighted = activeCategory === cat.id.toString() && !searchQuery;
            return (
              <button
                key={cat.id}
                ref={(el) => (mobileCatBtnRefs.current[cat.id.toString()] = el)}
                data-cat-id={cat.id}
                onClick={(e) => handleCategoryClick(cat.id, e)}
                className={`
                  relative flex-shrink-0 px-4 py-1.5 rounded-full border text-label-md
                  font-medium tracking-wide transition-all duration-300 whitespace-nowrap
                  ${isHighlighted
                    ? 'bg-secondary text-on-secondary border-secondary shadow-[0_0_12px_rgba(233,193,118,0.4)]'
                    : 'bg-transparent text-on-surface-variant border-outline-variant/40 hover:border-secondary/60 hover:text-secondary'
                  }
                `}
              >
                {cat.nombre}
                {isHighlighted && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-secondary rounded-full animate-pulse" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 px-4 pb-2.5 overflow-x-auto scrollbar-none">
          <span className="text-[11px] text-on-surface-variant uppercase tracking-widest flex-shrink-0 mr-1">Orden:</span>
          {[
            { id: 'relevancia', label: 'Relevancia' },
            { id: 'price-asc', label: 'Precio ↑' },
            { id: 'price-desc', label: 'Precio ↓' },
          ].map((opt) => (
            <button
              key={opt.id}
              onClick={() => setSortBy(opt.id)}
              className={`
                flex-shrink-0 px-3 py-1 rounded-full text-[11px] tracking-wide border transition-all duration-200
                ${sortBy === opt.id
                  ? 'bg-secondary/20 text-secondary border-secondary/50'
                  : 'bg-transparent text-on-surface-variant border-outline-variant/30 hover:border-secondary/40 hover:text-secondary'
                }
              `}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Catalog Container */}
      <div className="px-4 md:px-margin-desktop max-w-container-max mx-auto flex flex-col lg:flex-row gap-gutter py-8 lg:py-12">
        
        {/* Filters Sidebar */}
        <aside className="hidden lg:block w-64 flex-shrink-0 space-y-10">
          <div className="sticky top-28">
            
            {/* Buscador */}
            <div className="mb-8">
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant">
                  search
                </span>
                <input
                  type="text"
                  placeholder="Buscar en la colección..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-surface-container border border-outline-variant/30 text-on-surface pl-10 pr-9 py-3 focus:outline-none focus:border-secondary transition-colors"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-secondary transition-colors flex items-center justify-center"
                    aria-label="Limpiar búsqueda"
                  >
                    <span className="material-symbols-outlined text-base">close</span>
                  </button>
                )}
              </div>
            </div>

            <h3 className="font-label-md text-label-md uppercase tracking-widest text-on-surface-variant mb-6">
              Categorías
            </h3>
            <ul className="space-y-4">
              {visibleCategories.map((cat, index) => {
                const catIdStr = cat.id.toString();
                const isActive = activeCategory === catIdStr && !searchQuery;
                const formatNumber = (num) => num < 10 ? `0${num}` : num;
                return (
                  <li key={cat.id}>
                    <a
                      onClick={(e) => handleCategoryClick(cat.id, e)}
                      className={`font-headline-sm text-headline-sm hover:text-secondary transition-all duration-300 flex items-center justify-between group cursor-pointer border-l-2 py-0.5 ${
                        isActive
                          ? 'text-secondary font-medium border-secondary pl-3'
                          : 'text-on-surface-variant border-transparent pl-0 hover:pl-2'
                      }`}
                      href={`#section-${cat.id}`}
                    >
                      <span>{cat.nombre}</span>
                      <span 
                        className={`text-label-sm transition-all duration-300 ${
                          isActive ? 'opacity-100 text-secondary' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {formatNumber(index + 1)}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>

            <div className="pt-8 mt-8 border-t border-outline-variant/20">
              <h3 className="font-label-md text-label-md uppercase tracking-widest text-on-surface-variant mb-6">
                Ordenar por
              </h3>
              <div className="flex flex-col gap-4">
                <label className="flex items-center gap-3 cursor-pointer group">
                  <input
                    className="form-radio bg-transparent border-outline-variant text-secondary focus:ring-secondary/20"
                    name="sort"
                    type="radio"
                    checked={sortBy === 'relevancia'}
                    onChange={() => setSortBy('relevancia')}
                  />
                  <span className="text-label-md text-on-surface group-hover:text-secondary transition-colors">
                    Relevancia
                  </span>
                </label>
                <label className="flex items-center gap-3 cursor-pointer group">
                  <input
                    className="form-radio bg-transparent border-outline-variant text-secondary focus:ring-secondary/20"
                    name="sort"
                    type="radio"
                    checked={sortBy === 'price-asc'}
                    onChange={() => setSortBy('price-asc')}
                  />
                  <span className="text-label-md text-on-surface group-hover:text-secondary transition-colors">
                    Precio: Menor a Mayor
                  </span>
                </label>
                <label className="flex items-center gap-3 cursor-pointer group">
                  <input
                    className="form-radio bg-transparent border-outline-variant text-secondary focus:ring-secondary/20"
                    name="sort"
                    type="radio"
                    checked={sortBy === 'price-desc'}
                    onChange={() => setSortBy('price-desc')}
                  />
                  <span className="text-label-md text-on-surface group-hover:text-secondary transition-colors">
                    Precio: Mayor a Menor
                  </span>
                </label>
              </div>
            </div>
          </div>
        </aside>

        {/* Product Display Area */}
        <div className="flex-grow">
          
          {searchQuery ? (
            /* Resultados de búsqueda global */
            <section className="mb-20">
              <div className="flex flex-col md:flex-row md:items-baseline justify-between gap-4 mb-10 border-b border-outline-variant/10 pb-4">
                <h2 className="font-display-lg text-[32px] md:text-headline-md">Resultados de búsqueda</h2>
                <p className="font-body-md text-on-surface-variant italic max-w-md">
                  {searchedProducts.length} productos encontrados para "{searchQuery}"
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-x-3 gap-y-6 sm:gap-x-gutter sm:gap-y-10">
                {searchedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    isMesaMode={isMesaMode}
                    isAdded={addedProductIds[product.id]}
                    onSelectProduct={handleSelectProduct}
                    handleAddToCartWithFeedback={handleAddToCartWithFeedback}
                  />
                ))}
              </div>
              {searchedProducts.length === 0 && (
                <div className="text-center py-20 text-on-surface-variant">
                  No se encontraron productos que coincidan con tu búsqueda.
                </div>
              )}
            </section>
          ) : (
            /* Mostrar por categorías */
            visibleCategories.map(category => {
              const categoryProducts = getSortedProducts(
                products.filter((p) =>
                  category.id === UNCATEGORIZED_ID
                    ? !p.categoria_id || !categoryIdSet.has(Number(p.categoria_id))
                    : Number(p.categoria_id) === Number(category.id)
                )
              );
              if (categoryProducts.length === 0) return null;

              const isBento = category.nombre.toLowerCase().includes('temporada') || category.nombre.toLowerCase().includes('oferta') || category.nombre.toLowerCase().includes('rara');

              return (
                <section 
                  key={category.id}
                  id={`section-${category.id}`}
                  ref={(el) => sectionRefs.current[category.id] = el}
                  className="mb-20 scroll-mt-40 lg:scroll-mt-28 transition-all duration-1000"
                >
                  <div className="flex flex-col md:flex-row md:items-baseline justify-between gap-4 mb-10 border-b border-outline-variant/10 pb-4">
                    <h2 className={`font-display-lg text-[32px] md:text-headline-md ${isBento ? 'text-secondary' : ''}`}>
                      {category.nombre}
                    </h2>
                    <p className="font-body-md text-on-surface-variant italic max-w-md">
                      {category.descripcion}
                    </p>
                  </div>
                  
                  {isBento ? (
                    <BentoGrid 
                      products={categoryProducts}
                      isMesaMode={isMesaMode}
                      addedProductIds={addedProductIds} 
                      onSelectProduct={handleSelectProduct} 
                      handleAddToCartWithFeedback={handleAddToCartWithFeedback} 
                    />
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-x-3 gap-y-6 sm:gap-x-gutter sm:gap-y-10">
                      {categoryProducts.map((product) => (
                        <ProductCard 
                          key={product.id} 
                          product={product}
                          isMesaMode={isMesaMode}
                          isAdded={addedProductIds[product.id]} 
                          onSelectProduct={handleSelectProduct} 
                          handleAddToCartWithFeedback={handleAddToCartWithFeedback} 
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}

/* Componente Auxiliar: Skeleton shimmer para imágenes */
function ImageSkeleton() {
  return (
    <div className="absolute inset-0 z-10 overflow-hidden bg-surface-container">
      <div
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(90deg, transparent 0%, rgba(233,193,118,0.08) 50%, transparent 100%)',
          backgroundSize: '200% 100%',
          animation: 'img-shimmer 1.6s ease-in-out infinite',
        }}
      />
      {/* Líneas de skeleton */}
      <div className="absolute bottom-0 left-0 w-full p-4 space-y-2">
        <div className="h-2 w-2/3 rounded-full bg-outline-variant/20" />
        <div className="h-2 w-1/2 rounded-full bg-outline-variant/10" />
      </div>
    </div>
  );
}

/* Componente Auxiliar: Tarjeta de Producto Estándar */
function ProductCard({ product, isMesaMode, isAdded, onSelectProduct, handleAddToCartWithFeedback }) {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const hasPhoto = Boolean(product.foto_url) && !imgError;
  const displayPrice = getDisplayPrice(product, isMesaMode);

  return (
    <div
      className="bottle-card group cursor-pointer"
      onClick={() => onSelectProduct(product)}
    >
      {/* Imagen */}
      <div className="relative bg-surface-container aspect-[3/4] overflow-hidden border border-outline-variant/10 group-hover:border-secondary/30 transition-all duration-500">
        {hasPhoto ? (
          <>
            {!imgLoaded && <ImageSkeleton />}
            <img
              className={`w-full h-full object-cover transition-all duration-700 group-hover:scale-105 ${
                imgLoaded ? 'opacity-100' : 'opacity-0'
              }`}
              src={product.foto_url}
              alt={product.nombre}
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgError(true)}
            />
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-b from-surface-container to-surface-container-low">
            <span className="material-symbols-outlined text-3xl text-secondary/60 mb-1.5">
              local_bar
            </span>
            <span className="text-[11px] text-on-surface-variant line-clamp-2">
              {product.nombre}
            </span>
          </div>
        )}

        {/* Badge de marca */}
        {product.marca && (
          <div className="absolute top-2 left-2">
            <span className="bg-surface/80 backdrop-blur px-2 py-0.5 text-[10px] text-secondary border border-secondary/30 uppercase tracking-wide">
              {product.marca}
            </span>
          </div>
        )}

        {/* Botón añadir: solo en catálogo de domicilios (oculto en carta de mesa) */}
        {!isMesaMode && (
          <div
            className="absolute bottom-0 left-0 w-full"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile: botón compacto con ícono, siempre visible */}
            <button
              onClick={(e) => handleAddToCartWithFeedback(product, e)}
              className={`lg:hidden w-full py-2 text-[11px] font-medium uppercase tracking-wider flex items-center justify-center gap-1 transition-colors duration-300 ${
                isAdded
                  ? 'bg-secondary text-background'
                  : 'bg-background/90 text-secondary border-t border-secondary/30 hover:bg-secondary hover:text-background'
              }`}
            >
              <span className="material-symbols-outlined text-[14px]">
                {isAdded ? 'check' : 'add_shopping_cart'}
              </span>
              {isAdded ? 'Añadido' : 'Agregar'}
            </button>

            {/* Desktop: overlay que aparece en hover */}
            <div className="hidden lg:block opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 p-3">
              <button
                onClick={(e) => handleAddToCartWithFeedback(product, e)}
                className={`w-full py-2.5 border text-secondary font-label-md uppercase tracking-widest transition-colors duration-300 flex items-center justify-center gap-2 text-[12px] ${
                  isAdded
                    ? 'bg-secondary text-background border-secondary'
                    : 'bg-background/95 border-secondary hover:bg-secondary hover:text-background'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">
                  {isAdded ? 'check' : 'add_shopping_cart'}
                </span>
                {isAdded ? 'Añadido' : 'Añadir al Carrito'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Info del producto */}
      <div className="mt-2 space-y-0.5 px-0.5">
        <h3 className="font-medium text-[13px] leading-snug group-hover:text-secondary transition-colors line-clamp-2 text-on-surface">
          {product.nombre}
        </h3>
        <span className="text-secondary font-semibold text-[13px]">
          {formatCOP(displayPrice)}
        </span>
      </div>
    </div>
  );
}

/* Imagen con fade-in para el Bento Grid */
function BentoImage({ src, alt, className }) {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  if (!src || error) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-surface-container">
        <span className="material-symbols-outlined text-5xl text-secondary/40">local_bar</span>
      </div>
    );
  }
  return (
    <>
      {!loaded && (
        <div className="absolute inset-0 bg-surface-container overflow-hidden">
          <div
            style={{
              position: 'absolute', inset: 0,
              background: 'linear-gradient(90deg, transparent 0%, rgba(233,193,118,0.08) 50%, transparent 100%)',
              backgroundSize: '200% 100%',
              animation: 'img-shimmer 1.6s ease-in-out infinite',
            }}
          />
        </div>
      )}
      <img
        src={src}
        alt={alt}
        className={`${className} transition-opacity duration-700 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        onLoad={() => setLoaded(true)}
        onError={() => setError(true)}
      />
    </>
  );
}

/* Componente Auxiliar: Grid Bento para Colecciones Especiales (Temporada/Raras) */
function BentoGrid({ products, isMesaMode, addedProductIds, onSelectProduct, handleAddToCartWithFeedback }) {
  if (!products || products.length === 0) return null;
  
  const bentoProduct = products[0];
  const stackedProducts = products.slice(1, 3);
  const remainingProducts = products.slice(3); // Si hay más, los mostramos en tarjetas normales abajo

  return (
    <div className="space-y-12">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
        {/* Left Large Card (Bento Masterpiece) */}
        <div 
          onClick={() => onSelectProduct(bentoProduct)}
          className="relative h-[600px] bg-surface-container border border-secondary/20 overflow-hidden group cursor-pointer"
        >
          <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-transparent z-10" />
          <BentoImage src={bentoProduct.foto_url} alt={bentoProduct.nombre} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-1000" />
          <div className="absolute bottom-0 left-0 w-full p-8 z-20 space-y-4">
            <div className="flex items-center gap-2 text-secondary">
              <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>
                star
              </span>
              <span className="text-label-sm uppercase tracking-widest font-bold">Obra Maestra</span>
            </div>
            <h3 className="font-display-lg text-4xl text-on-surface">
              {bentoProduct.nombre}
            </h3>
            <p className="font-body-md text-on-surface-variant max-w-md line-clamp-2">
              {bentoProduct.descripcion}
            </p>
            <div className="pt-4 flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
              <span className="font-headline-sm text-headline-sm text-secondary">
                {formatCOP(getDisplayPrice(bentoProduct, isMesaMode))}
              </span>
              {!isMesaMode && (
                <button 
                  onClick={(e) => handleAddToCartWithFeedback(bentoProduct, e)}
                  className="px-8 py-3 bg-secondary text-background font-label-md uppercase tracking-widest hover:bg-white transition-colors duration-300"
                >
                  {addedProductIds[bentoProduct.id] ? 'Añadido' : 'Consultar'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Cards Stack */}
        {stackedProducts.length > 0 && (
          <div className="grid grid-rows-2 gap-gutter">
            {stackedProducts.map((product, index) => {
              const isSecond = index === 1;
              return (
                <div 
                  key={product.id}
                  onClick={() => onSelectProduct(product)}
                  className="relative bg-surface-container border border-outline-variant/10 overflow-hidden group p-8 flex flex-col justify-end cursor-pointer h-[290px] md:h-auto"
                >
                  {isSecond ? (
                    <BentoImage
                      src={product.foto_url}
                      alt={product.nombre}
                      className="absolute inset-0 w-full h-full object-cover opacity-20 transition-transform duration-700 group-hover:scale-105"
                    />
                  ) : (
                    <BentoImage
                      src={product.foto_url}
                      alt={product.nombre}
                      className="absolute top-0 right-0 w-1/2 h-full object-cover opacity-40 group-hover:scale-110 transition-transform duration-700"
                    />
                  )}
                  
                  <div className="relative z-10 flex flex-col h-full justify-end">
                    <span className="text-label-sm text-on-surface-variant uppercase tracking-widest">
                      {product.marca}
                    </span>
                    <h4 className="font-headline-sm text-headline-sm mt-2 line-clamp-2">
                      {product.nombre}
                    </h4>
                    <p className="text-secondary font-headline-sm text-headline-sm mt-2">
                      {formatCOP(getDisplayPrice(product, isMesaMode))}
                    </p>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectProduct(product);
                      }}
                      className="mt-auto self-start text-label-md text-secondary border-b border-secondary hover:text-white hover:border-white transition-all uppercase tracking-widest"
                    >
                      Ver Detalles
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Si hay más de 3 productos en esta colección especial, los mostramos abajo como tarjetas normales */}
      {remainingProducts.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-x-3 gap-y-6 sm:gap-x-gutter sm:gap-y-10 mt-12">
          {remainingProducts.map(product => (
            <ProductCard 
              key={product.id} 
              product={product}
              isMesaMode={isMesaMode}
              isAdded={addedProductIds[product.id]} 
              onSelectProduct={onSelectProduct} 
              handleAddToCartWithFeedback={handleAddToCartWithFeedback} 
            />
          ))}
        </div>
      )}
    </div>
  );
}
