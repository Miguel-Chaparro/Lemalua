import React, { createContext, useContext, useState, useEffect, useRef } from 'react';

const CatalogContext = createContext();

export function CatalogProvider({ children }) {
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  // useRef para evitar llamadas simultáneas al cargar páginas en segundo plano
  const fetchingRef = useRef(false);

  useEffect(() => {
    let isMounted = true;

    const enrichProductsWithCategory = (productList, categoryList) => {
      const catMap = new Map(categoryList.map((c) => [c.id, c.nombre]));
      return productList.map((p) => ({
        ...p,
        categoria_nombre: p.categoria_nombre || catMap.get(p.categoria_id) || '',
      }));
    };

    const fetchInitialData = async () => {
      try {
        setIsLoadingInitial(true);
        // 1. Cargar Categorías y Primera Página de Productos en paralelo
        // Usamos query param empresa_host=lemalua.com sin custom headers para evitar bloqueo de preflight CORS
        const [catRes, prodRes] = await Promise.all([
          fetch('https://billing.dommatos.com/api/public/categorias?empresa_host=lemalua.com'),
          fetch('https://billing.dommatos.com/api/public/productos?page=1&limit=50&empresa_host=lemalua.com'),
        ]);

        const [catData, prodData] = await Promise.all([
          catRes.json(),
          prodRes.json(),
        ]);

        let loadedCategories = [];
        if (catData.success && catData.data) {
          loadedCategories = catData.data;
        }

        let initialProducts = [];
        let totalPages = 1;

        if (prodData.success && prodData.data) {
          initialProducts = enrichProductsWithCategory(prodData.data, loadedCategories);
          totalPages = prodData.pagination?.totalPages || 1;
        }

        if (isMounted) {
          setCategories(loadedCategories);
          setProducts(initialProducts);
          setIsLoadingInitial(false);
        }

        // 2. Cargar las siguientes páginas en segundo plano
        if (totalPages > 1 && isMounted) {
          fetchRemainingPages(totalPages, initialProducts, loadedCategories);
        }

      } catch (err) {
        console.error("Error fetching catalog data:", err);
        setError("Ocurrió un error al cargar el catálogo.");
        setIsLoadingInitial(false);
      }
    };

    const fetchRemainingPages = async (totalPages, currentProducts, loadedCategories) => {
      if (fetchingRef.current) return;
      fetchingRef.current = true;
      let allProducts = [...currentProducts];

      for (let page = 2; page <= totalPages; page++) {
        try {
          const res = await fetch(`https://billing.dommatos.com/api/public/productos?page=${page}&limit=50&empresa_host=lemalua.com`);
          const data = await res.json();
          if (data.success && data.data) {
            const enriched = enrichProductsWithCategory(data.data, loadedCategories);
            allProducts = [...allProducts, ...enriched];
            // Actualizar estado de manera progresiva
            if (isMounted) {
               setProducts([...allProducts]);
            }
          }
        } catch (err) {
          console.error(`Error fetching page ${page}:`, err);
        }
      }
      fetchingRef.current = false;
    };

    fetchInitialData();

    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <CatalogContext.Provider value={{ categories, products, isLoadingInitial, error, searchQuery, setSearchQuery }}>
      {children}
    </CatalogContext.Provider>
  );
}

export const useCatalog = () => useContext(CatalogContext);
