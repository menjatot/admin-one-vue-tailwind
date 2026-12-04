import { createRouter, createWebHashHistory } from 'vue-router';
const Home = () => import('@/views/HomeView.vue')
import useLoginStore from '@/stores/login';
const LoginAqlaraView = () => import('@/views/LoginAqlaraView.vue')
const UnAutorizedComponent = () => import('@/components/UnAutorizedComponent.vue')

// const loginStore = useLoginStore();

const routes = [
  {
    meta: {
      title: 'Aqlara Login'
    },
    path: '/login',
    name: 'login',
    component: LoginAqlaraView
  },
  {
    path: '/unauthorized',
    name: 'Unauthorized',
    component: UnAutorizedComponent
  },
  {
    meta: {
      title: 'Aqlara Admin Panel',
      requiresAuth: true,
      requiredRole: 'admin'
    },
    path: '/admin',
    name: 'admin',
    children: [
      {
        title: 'Operarios',
      path: '/admin/operarios',
      name: 'operarios',
      component: () => import('@/views/OperariosView.vue')  
      },
      {
        title: 'Unidades Operativas',
      path: '/admin/unidades_operativas',
      name: 'unidadesOperativas',
      component: () => import('@/views/UOTableView.vue')  
      },
      {
        title: 'Zonas',
      path: '/admin/zonas',
      name: 'zonas',
      component: () => import('@/views/ZonasAdminView.vue') 
      },
      {
        title: 'Infraestructuras',
      path: '/admin/infraestructuras',
      name: 'infraestructuras',
      component: () => import('@/views/InfraestructurasAdminView.vue') 
      },
      {
        title: 'Puntos de Muestreo',
      path: '/admin/puntos_muestreo',
      name: 'puntosMuestreo',
      component: () => import('@/views/PuntosMuestreoAdminView.vue') 
      },
      {
        title: 'Parámetros de Calidad',
      path: '/admin/parametros_calidad',
      name: 'parametrosCalidad',
      component: () => import('@/views/ParametrosCalidadAdminView.vue')
      },
      {
        title: 'Proyectos',
      path: '/admin/centros_coste',
      name: 'centrosCoste',
      component: () => import('@/views/CentrosCosteAdminView.vue')
      },
      {
        title: 'Registro de Actividad',
      path: '/admin/audit',
      name: 'auditLog',
      component: () => import('@/views/AuditLogView.vue')
      },


    ],
  },
  {
    meta: {
      title: 'Aqlara Home',
      requiresAuth: true,
      blockedRoles: [1, '1', 10, '10']
    },
    path: '/',
    name: 'home',
    component:  () => import('@/views/ExcelUploaderView.vue')
  },
  {
    meta: {
      title: 'Mapa de Puntos de Muestreo',
      requiresAuth: true
    },
    path: '/mapa',
    name: 'mapa',
    component:  () => import('@/views/MapaPuntoMuestrasView.vue')
  },
  {
    // Document title tag
    // We combine it with defaultDocumentTitle set in `src/main.js` on router.afterEach hook
    meta: {
      title: 'Dashboard',
      requiresAuth: true
    },
    path: '/dashboard',
    name: 'dashboard',
    component: Home
  },
  {
    // Document title tag
    // We combine it with defaultDocumentTitle set in `src/main.js` on router.afterEach hook
    meta: {
      title: 'Panel de Control',
      requiresAuth: true,
      requiredRole: 'admin'
    },
    path: '/settings',
    name: 'settings',
    component: ()=>import('@/views/SettingsView.vue')
  },
  
  {
    meta: {
      title: 'Tables',
      requiresAuth: true
    },
    path: '/tables',
    name: 'tables',
    component: () => import('@/views/TablesView.vue')
  },
  {
    meta: {
      title: 'Forms',
      requiresAuth: true,
      blockedRoles: [10, '10']
    },
    path: '/forms',
    name: 'forms',
    component: () => import('@/views/FormAnaliticaView.vue')
  },
  {
    meta: {
      title: 'Tabla de Analiticas',
      requiresAuth: true
    },
    path: '/tablaAnaliticas',
    name: 'tablaAnaliticas',
    component: () => import('@/views/AnaliticsTableView.vue')
  },
  {
    meta: {
      title: 'Control SINAC',
      requiresAuth: true,
      // Solo Gestor (2) y Administrador (99): lista blanca, no lista negra.
      allowedRoles: [2, '2', 99, '99']
    },
    path: '/controlSinac',
    name: 'controlSinac',
    component: () => import('@/views/ControlSinacView.vue')
  },
  {
    meta: {
      title: 'Video',
      requiresAuth: true
    },
    path: '/video',
    name: 'video',
    component: () => import('@/views/videoView.vue')
  },
  {
    meta: {
      title: 'Profile',
      requiresAuth: true
    },
    path: '/profile',
    name: 'profile',
    component: () => import('@/views/ProfileView.vue')
  },
  {
    meta: {
      title: 'Ui',
      requiresAuth: true
    },
    path: '/ui',
    name: 'ui',
    component: () => import('@/views/UiView.vue')
  },
  {
    meta: {
      title: 'Responsive layout',
      requiresAuth: true
    },
    path: '/responsive',
    name: 'responsive',
    component: () => import('@/views/ResponsiveView.vue')
  },
  {
    meta: {
      title: 'Login'
    },
    path: '/login_original',
    name: 'login_original',
    component: () => import('@/views/LoginView.vue')
  },
  {
    meta: {
      title: 'Error'
    },
    path: '/error',
    name: 'error',
    component: () => import('@/views/ErrorView.vue')
  },
  {
    meta: {
      title: 'Sinaq',
      requiresAuth: true,
      blockedRoles: [1, '1', 10, '10']
    },
    path: '/sinaq',
    name: 'sinaq',
    component: () => import('@/views/ExcelUploaderView.vue')
  },
  {
    meta: {
      title: 'Style selector'
    },
    path: '/style',
    name: 'style',
    component: () => import('@/views/StyleView.vue')
  },
  // {
  //   meta: {
  //     title: 'PrimeVue Table Example',
  //     requiresAuth: true
  //   },
  //   path: '/prime-table',
  //   name: 'prime-table',
  //   component: () => import('@/views/PrimeTableExampleView.vue')
  // }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    return savedPosition || { top: 0 }
  }
})

// Función para verificar permisos de usuario
const checkUserPermission = (userRole, requiredRole) => {
  // Normalizar roles de admin: '99', 99, y 'admin' son equivalentes
  const adminRoles = ['admin', '99', 99]
  
  if (requiredRole === 'admin') {
    return adminRoles.includes(userRole)
  }
  
  // Para otros roles, comparación directa
  return userRole === requiredRole
}

// Guard de navegacion mejorado con seguridad de sesión

router.beforeEach((to, from, next) => {
  const loginStore = useLoginStore();
  const requiresAuth = to.matched.some(record => record.meta.requiresAuth);

  if (requiresAuth) {
    // Verificar si está autenticado
    if (!loginStore.isAuthenticated) {
      console.warn('Usuario no autenticado, redirigiendo a login')
      next({name: 'login'});
      return;
    }

    // Verificar si la sesión ha expirado
    if (!loginStore.checkSessionExpiry()) {
      console.warn('Sesión expirada, redirigiendo a login')
      next({name: 'login'});
      return;
    }

    // Verificar autorización por roles si es requerido
    const requiredRole = to.meta.requiredRole;
    if (requiredRole) {
      const hasPermission = checkUserPermission(loginStore.userRole, requiredRole);
      if (!hasPermission) {
        console.warn('Usuario sin permisos suficientes', {
          userRole: loginStore.userRole,
          requiredRole: requiredRole
        });
        next({name: 'Unauthorized'});
        return;
      }
    }

    // Verificar si el rol del usuario está bloqueado para esta ruta
    const blockedRoles = to.meta.blockedRoles;
    if (blockedRoles && blockedRoles.includes(loginStore.userRole)) {
      console.warn('Rol bloqueado para esta ruta', {
        userRole: loginStore.userRole,
        blockedRoles: blockedRoles
      });
      next({name: 'Unauthorized'});
      return;
    }

    // Lista blanca de roles: si la ruta la declara, solo entran esos
    const allowedRoles = to.meta.allowedRoles;
    if (allowedRoles) {
      const rol = String(loginStore.userRole ?? '').trim();
      const permitido = rol !== '' && allowedRoles.map((r) => String(r).trim()).includes(rol);
      if (!permitido) {
        console.warn('Rol sin acceso a esta ruta', {
          userRole: loginStore.userRole,
          allowedRoles: allowedRoles
        });
        next({name: 'Unauthorized'});
        return;
      }
    }

    // Renovar sesión en cada navegación autenticada
    loginStore.renewSession();
  }

  next();
})

export default router
