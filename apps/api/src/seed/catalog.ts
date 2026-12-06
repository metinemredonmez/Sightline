import type { TypeSpec } from '../domain/catalog.ts';

/** Örnek kurum: kişiler ve kurum uydurmadır. Kurum adı ORG_NAME ile verilir. */

export const TEAMS: { key: string; name: string; department: string }[] = [
  { key: 'triage', name: 'Genel inceleme', department: 'Hizmet masası' },
  { key: 'platform', name: 'Platform ve sanallaştırma', department: 'BT altyapı' },
  { key: 'network', name: 'Ağ', department: 'BT altyapı' },
  { key: 'backup', name: 'Yedekleme', department: 'BT altyapı' },
  { key: 'itsupport', name: 'BT destek', department: 'BT altyapı' },
  { key: 'netsec', name: 'Ağ güvenliği', department: 'Bilgi güvenliği' },
  { key: 'secops', name: 'Güvenlik operasyonları', department: 'Bilgi güvenliği' },
  { key: 'iam', name: 'Kimlik ve erişim', department: 'Bilgi güvenliği' },
  { key: 'support', name: 'Müşteri desteği', department: 'Müşteri hizmetleri' },
  { key: 'dev', name: 'Yazılım geliştirme', department: 'Ürün' },
  { key: 'qa', name: 'Kalite', department: 'Ürün' },
  { key: 'hr', name: 'İnsan kaynakları', department: 'İnsan kaynakları' },
  { key: 'facilities', name: 'İdari işler', department: 'İdari işler' },
  { key: 'procurement', name: 'Satın alma', department: 'Finans' },
];

export interface SeedUser {
  key: string;
  name: string;
  email: string;
  title: string;
  department: string;
  roles?: string[];
  teams?: string[];
  manager?: string;
  persona?: string;
}

export const USERS: SeedUser[] = [
  { key: 'ozan', name: 'Ozan Yurt', email: 'ozan@ornek.test', title: 'BT direktörü', department: 'BT', roles: ['portfolio'], persona: 'Yönetici: bütün ürün ve ekiplerin durumu, onaylar' },
  { key: 'deniz', name: 'Deniz Arslan', email: 'deniz@ornek.test', title: 'Uygulama geliştirici', department: 'Finans uygulamaları', manager: 'mert', persona: 'Talep sahibi: sunucu ve erişim ister' },
  { key: 'mert', name: 'Mert Kaya', email: 'mert@ornek.test', title: 'Finans uygulamaları müdürü', department: 'Finans uygulamaları', manager: 'ozan', persona: 'Onaylayan yönetici' },
  { key: 'selin', name: 'Selin Yıldız', email: 'selin@ornek.test', title: 'Değişiklik yöneticisi', department: 'BT', roles: ['cm'], manager: 'ozan', persona: 'CM: kurulumu onaylar' },
  { key: 'burak', name: 'Burak Şahin', email: 'burak@ornek.test', title: 'Sanallaştırma uzmanı', department: 'BT altyapı', teams: ['platform'], manager: 'ozan', persona: 'Platform ekibi: VM kurar' },
  { key: 'ece', name: 'Ece Demir', email: 'ece@ornek.test', title: 'Ağ uzmanı', department: 'BT altyapı', teams: ['network'], manager: 'ozan' },
  { key: 'gizem', name: 'Gizem Koç', email: 'gizem@ornek.test', title: 'Yedekleme uzmanı', department: 'BT altyapı', teams: ['backup'], manager: 'ozan' },
  { key: 'efe', name: 'Efe Tunç', email: 'efe@ornek.test', title: 'BT destek uzmanı', department: 'BT altyapı', teams: ['itsupport'], manager: 'ozan' },
  { key: 'tolga', name: 'Tolga Kurt', email: 'tolga@ornek.test', title: 'Ağ güvenliği uzmanı', department: 'Bilgi güvenliği', teams: ['netsec'], roles: ['netsec_approver'], manager: 'nur' },
  { key: 'can', name: 'Can Öztürk', email: 'can@ornek.test', title: 'SOC analisti', department: 'Bilgi güvenliği', teams: ['secops'], manager: 'nur', persona: 'Güvenlik ekibi: eksik kontrolü görür' },
  { key: 'baran', name: 'Baran Işık', email: 'baran@ornek.test', title: 'Kimlik ve erişim uzmanı', department: 'Bilgi güvenliği', teams: ['iam'], manager: 'nur' },
  { key: 'nur', name: 'Nur Şen', email: 'nur@ornek.test', title: 'Bilgi güvenliği yöneticisi', department: 'Bilgi güvenliği', roles: ['ciso'], manager: 'ozan' },
  { key: 'okan', name: 'Okan Çelik', email: 'okan@ornek.test', title: 'Müşteri temsilcisi', department: 'Müşteri hizmetleri', teams: ['support'], manager: 'ozan', persona: 'Destek: müşteri adına talep açar' },
  { key: 'elif', name: 'Elif Güneş', email: 'elif@ornek.test', title: 'Yazılım geliştirici', department: 'Ürün', teams: ['dev'], manager: 'ozan' },
  { key: 'ayse', name: 'Ayşe Polat', email: 'ayse@ornek.test', title: 'Test uzmanı', department: 'Ürün', teams: ['qa'], manager: 'ozan' },
  { key: 'zeynep', name: 'Zeynep Aydın', email: 'zeynep@ornek.test', title: 'İK uzmanı', department: 'İnsan kaynakları', teams: ['hr'], manager: 'ozan' },
  { key: 'murat', name: 'Murat Aksu', email: 'murat@ornek.test', title: 'İdari işler sorumlusu', department: 'İdari işler', teams: ['facilities'], manager: 'ozan' },
  { key: 'hakan', name: 'Hakan Erdem', email: 'hakan@ornek.test', title: 'Satın alma müdürü', department: 'Finans', teams: ['procurement'], roles: ['budget_owner'], manager: 'ozan' },
  { key: 'leyla', name: 'Leyla Aksoy', email: 'leyla@ornek.test', title: 'İç denetçi', department: 'Denetim', roles: ['auditor'], persona: 'Denetçi: kararı ve dayanağını görür' },
  { key: 'kerem', name: 'Kerem Tan', email: 'kerem@ornek.test', title: 'Platform yöneticisi', department: 'BT', roles: ['admin'], teams: ['triage'], manager: 'ozan', persona: 'Yönetim paneli: ürün, form, kural' },
  { key: 'sevda', name: 'Sevda Ateş', email: 'sevda@ornek.test', title: 'Analist (ayrıldı)', department: 'Finans uygulamaları', manager: 'mert' },
];

export const PRODUCTS = [
  { key: 'infra', name: 'Altyapı hizmetleri', description: 'Sunucu, ağ, erişim ve güvenlik talepleri', owner: 'burak', team: 'triage' },
  { key: 'reporting', name: 'Raporlama ürünü', description: 'Müşterilere sunulan raporlama uygulaması', owner: 'elif', team: 'support' },
  { key: 'cmdb', name: 'Varlık envanteri (CMDB)', description: 'Bağlı uygulama: sahiplik incelemesi açar', owner: 'burak', team: 'triage' },
  { key: 'corporate', name: 'Kurumsal hizmetler', description: 'İK, idari işler ve satın alma', owner: 'zeynep', team: 'triage' },
];

type TypeDef = { key: string; name: string; family: string; product: string; team: string; description: string; icon: string; keywords: string[]; spec: Partial<TypeSpec> & Pick<TypeSpec, 'fields'> };

const yes = { field: 'internet_access', equals: true };

export const TYPES: TypeDef[] = [
  {
    key: 'server-vm',
    name: 'Sunucu kurulumu',
    family: 'Sunucu ve platform',
    product: 'infra',
    team: 'platform',
    icon: 'server',
    description: 'Yeni sanal sunucu. Ön kontrol, yönetici ve CM onayı, ağ ve kurulum işleri, EDR, SIEM ve yedekleme kontrolleriyle teslim.',
    keywords: ['sunucu', 'vm', 'sanal', 'linux', 'windows', 'vcenter', 'makine', 'cpu', 'ram'],
    spec: {
      titleFrom: ['project', 'environment'],
      fields: [
        { key: 'project', label: 'Proje / uygulama', type: 'text', required: true },
        { key: 'justification', label: 'İş gerekçesi', type: 'textarea', required: true, scope: true },
        { key: 'service_owner', label: 'Hizmet sahibi', type: 'user', required: true, help: 'Sunucunun yaşam boyu sahibi' },
        { key: 'environment', label: 'Ortam', type: 'select', options: ['Üretim', 'Test', 'Geliştirme'], required: true, scope: true },
        { key: 'os', label: 'İşletim sistemi şablonu', type: 'select', options: ['RHEL 9', 'Ubuntu 24.04', 'Windows Server 2025'], required: true, scope: true },
        { key: 'vcpu', label: 'vCPU', type: 'number', min: 1, max: 32, required: true, scope: true },
        { key: 'ram_gb', label: 'RAM (GB)', type: 'number', min: 2, max: 256, required: true, scope: true },
        { key: 'disk_gb', label: 'Disk (GB)', type: 'number', min: 20, max: 4000, required: true, scope: true },
        { key: 'data_class', label: 'Veri sınıfı', type: 'select', options: ['Genel', 'Hizmete özel', 'Kişisel veri', 'Gizli'], required: true, scope: true },
        { key: 'cost_center', label: 'Maliyet merkezi', type: 'text', required: true },
        { key: 'usage_end', label: 'Kullanım bitiş tarihi', type: 'date', required: true, scope: true, showIf: { field: 'environment', notEquals: 'Üretim' }, help: 'Süreli kaynak: bitişte yenileme ya da emeklilik akışı başlar' },
        { key: 'internet_access', label: 'Dış internet erişimi gerekli', type: 'bool', scope: true },
        { key: 'internet_justification', label: 'İnternet erişimi gerekçesi', type: 'textarea', required: true, scope: true, showIf: yes },
      ],
      approvals: [
        { key: 'manager', label: 'Yönetici onayı: iş ihtiyacı', kind: 'manager' },
        { key: 'cm', label: 'Değişiklik yönetimi onayı: kurulum', kind: 'role', role: 'cm' },
        { key: 'internet', label: 'Ağ güvenliği onayı: internet erişimi', kind: 'role', role: 'netsec_approver', risk: 'Dış internete açılan sunucu', when: yes },
      ],
      plan: [
        { key: 'ipdns', title: 'IP ve DNS kaydı', team: 'network', outputs: [{ key: 'hostname', label: 'Hostname' }, { key: 'ip', label: 'IP adresi' }], done: 'IP ve DNS kaydı ayrıldı', dueHours: 8 },
        {
          key: 'vm',
          title: 'VM oluştur (vCenter)',
          team: 'platform',
          after: ['ipdns'],
          outputs: [
            { key: 'vm_id', label: 'vCenter VM kimliği' },
            { key: 'vcpu', label: 'Açılan vCPU', type: 'number' },
            { key: 'ram_gb', label: 'Açılan RAM (GB)', type: 'number' },
          ],
          done: 'VM oluşturuldu',
          dueHours: 24,
        },
        { key: 'edr', title: 'EDR ajanı kaydı', team: 'secops', after: ['vm'], done: 'EDR ajanı kuruldu', dueHours: 8 },
        { key: 'siem', title: 'SIEM log akışı', team: 'secops', after: ['vm'], done: 'SIEM log kaynağı eklendi', dueHours: 8 },
        { key: 'backup', title: 'Yedekleme politikası ata', team: 'backup', after: ['vm'], done: 'Yedekleme politikası atandı', dueHours: 8 },
        { key: 'fw', title: 'Firewall kuralı: internet çıkışı', team: 'netsec', after: ['vm'], outputs: [{ key: 'rule_ref', label: 'Kural kimliği' }], done: 'İnternet çıkış kuralı uygulandı', when: yes },
      ],
      controls: [
        { key: 'edr', label: 'EDR kaydı', team: 'secops', expected: 'EDR son görülme zamanı bekleniyor' },
        { key: 'siem', label: 'SIEM log akışı', team: 'secops', expected: 'SIEM ilk logu bekliyor' },
        { key: 'backup', label: 'İlk başarılı yedek', team: 'backup', expected: 'İlk başarılı yedek bekleniyor' },
      ],
      asset: {
        kind: 'vm',
        fromStep: 'vm',
        nameFrom: 'hostname',
        approved: { vcpu: 'vcpu', ram_gb: 'ram_gb', disk_gb: 'disk_gb', os: 'os' },
        observed: { vcpu: 'vcpu', ram_gb: 'ram_gb' },
        expiresFrom: 'usage_end',
        environmentFrom: 'environment',
        team: 'platform',
      },
      sla: { firstResponseHours: 4, resolveHours: 72 },
      priority: { default: 'P3', field: 'environment', map: { Üretim: 'P2', Test: 'P3', Geliştirme: 'P4' } },
    },
  },
  {
    key: 'vpn-access',
    name: 'Süreli VPN erişimi',
    family: 'Kimlik ve erişim',
    product: 'infra',
    team: 'iam',
    icon: 'key',
    description: 'Tedarikçi ya da çalışan için bitiş tarihli VPN. Süre sonunda kaldırma doğrulanır; uzatma yeni karardır.',
    keywords: ['vpn', 'erişim', 'tedarikçi', 'uzaktan', 'yetki'],
    spec: {
      titleFrom: ['person_name', 'company'],
      fields: [
        { key: 'person_name', label: 'Erişim verilecek kişi', type: 'text', required: true },
        { key: 'company', label: 'Firma', type: 'text', required: true },
        { key: 'target_systems', label: 'Erişilecek sistemler', type: 'textarea', required: true, scope: true },
        { key: 'access_start', label: 'Başlangıç', type: 'date', required: true, scope: true },
        { key: 'access_end', label: 'Bitiş tarihi', type: 'date', required: true, scope: true },
        { key: 'justification', label: 'Gerekçe', type: 'textarea', required: true },
      ],
      approvals: [
        { key: 'manager', label: 'Yönetici onayı', kind: 'manager' },
        { key: 'ciso', label: 'Bilgi güvenliği onayı', kind: 'role', role: 'ciso', risk: 'Dış kişiye iç ağ erişimi' },
      ],
      plan: [{ key: 'account', title: 'VPN hesabı ve grup üyeliği', team: 'iam', outputs: [{ key: 'account', label: 'VPN hesap adı' }], done: 'VPN hesabı açıldı', dueHours: 8 }],
      controls: [{ key: 'mfa', label: 'VPN MFA kaydı', team: 'iam', expected: 'MFA kaydı doğrulanıyor' }],
      asset: { kind: 'vpn_access', fromStep: 'account', nameFrom: 'person_name', approved: { systems: 'target_systems', end: 'access_end' }, observed: {}, expiresFrom: 'access_end', team: 'iam' },
      sla: { resolveHours: 24 },
    },
  },
  {
    key: 'firewall-rule',
    name: 'Firewall kuralı',
    family: 'Ağ ve firewall',
    product: 'infra',
    team: 'netsec',
    icon: 'shield',
    description: 'Kaynak, hedef ve port. Geçici kuralın sahibi, gerekçesi ve bitişi olur; süre sonunda kaldırma doğrulanır.',
    keywords: ['firewall', 'port', 'kural', 'erişim', 'ağ', 'vlan'],
    spec: {
      titleFrom: ['destination', 'port'],
      fields: [
        { key: 'source', label: 'Kaynak (IP / ağ)', type: 'text', required: true, scope: true },
        { key: 'destination', label: 'Hedef (IP / ağ)', type: 'text', required: true, scope: true },
        { key: 'port', label: 'Port / protokol', type: 'text', required: true, scope: true },
        { key: 'permanent', label: 'Kalıcı kural', type: 'bool', scope: true },
        { key: 'rule_end', label: 'Kural bitiş tarihi', type: 'date', required: true, scope: true, showIf: { field: 'permanent', notEquals: true } },
        { key: 'justification', label: 'Gerekçe', type: 'textarea', required: true },
      ],
      approvals: [
        { key: 'manager', label: 'Yönetici onayı', kind: 'manager' },
        { key: 'netsec', label: 'Ağ güvenliği onayı: kural kapsamı', kind: 'role', role: 'netsec_approver', risk: 'Ağ bölümleri arasında yeni erişim' },
      ],
      plan: [
        { key: 'apply', title: 'Kuralı uygula', team: 'netsec', outputs: [{ key: 'rule_ref', label: 'Kural kimliği' }], done: 'Firewall kuralı uygulandı', dueHours: 24 },
        { key: 'verify', title: 'Erişimi doğrula', team: 'network', after: ['apply'], done: 'Erişim doğrulandı', dueHours: 8 },
      ],
      asset: { kind: 'firewall_rule', fromStep: 'apply', nameFrom: 'destination', approved: { source: 'source', destination: 'destination', port: 'port' }, observed: {}, expiresFrom: 'rule_end', team: 'netsec' },
      sla: { resolveHours: 48 },
    },
  },
  {
    key: 'bug-report',
    name: 'Ürün hata bildirimi',
    family: 'Ürün desteği',
    product: 'reporting',
    team: 'support',
    icon: 'bug',
    description: 'Müşteri ya da kullanıcı hatası. Destek doğrular, geliştirme düzeltir, kalite test eder. Aynı hata ortak işe bağlanır.',
    keywords: ['hata', 'bug', 'çalışmıyor', 'boş', 'rapor', 'müşteri', 'sorun'],
    spec: {
      fields: [
        { key: 'affected_version', label: 'Etkilenen sürüm', type: 'text' },
        { key: 'steps', label: 'Nasıl oluşuyor?', type: 'textarea', required: true },
        { key: 'impact', label: 'Etki', type: 'select', options: ['Tek kullanıcı', 'Bir müşteri', 'Birden çok müşteri'], required: true },
      ],
      plan: [
        { key: 'verify', title: 'Hatayı doğrula', team: 'support', done: 'Destek ekibi hatayı doğruladı', dueHours: 8 },
        { key: 'fix', title: 'Düzelt', team: 'dev', after: ['verify'], done: 'Düzeltme hazır', dueHours: 72 },
        { key: 'test', title: 'Sonucu test et', team: 'qa', after: ['fix'], done: 'Kalite testi geçti', dueHours: 24 },
      ],
      sla: { firstResponseHours: 4, resolveHours: 120 },
      priority: { default: 'P3', field: 'impact', map: { 'Tek kullanıcı': 'P4', 'Bir müşteri': 'P3', 'Birden çok müşteri': 'P2' } },
    },
  },
  {
    key: 'feature-request',
    name: 'Özellik isteği',
    family: 'Ürün desteği',
    product: 'reporting',
    team: 'dev',
    icon: 'sparkles',
    description: 'Yeni özellik önerisi. Değerlendirme kuyruğuna düşer.',
    keywords: ['özellik', 'öneri', 'istek', 'yeni', 'geliştirme'],
    spec: {
      fields: [
        { key: 'need', label: 'İhtiyaç', type: 'textarea', required: true },
        { key: 'benefit', label: 'Beklenen fayda', type: 'textarea' },
      ],
    },
  },
  {
    key: 'onboarding',
    name: 'İşe giriş: yeni çalışan',
    family: 'İşe giriş ve çıkış',
    product: 'corporate',
    team: 'hr',
    icon: 'users',
    description: 'Hesap, ekipman ve teslim işleri ayrı sorumlulara gider. Satın alma gerekiyorsa önce o tamamlanır.',
    keywords: ['işe giriş', 'yeni çalışan', 'ekipman', 'bilgisayar', 'hesap', 'laptop'],
    spec: {
      titleFrom: ['employee_name'],
      fields: [
        { key: 'employee_name', label: 'Çalışanın adı', type: 'text', required: true },
        { key: 'start_date', label: 'Başlangıç tarihi', type: 'date', required: true },
        { key: 'role_title', label: 'Görevi', type: 'text', required: true },
        { key: 'team_name', label: 'Birimi', type: 'text', required: true },
        { key: 'laptop', label: 'Bilgisayar', type: 'select', options: ['Standart dizüstü', 'Geliştirici dizüstü', 'Yok'], required: true },
        { key: 'needs_purchase', label: 'Ekipman satın alınacak', type: 'bool' },
      ],
      approvals: [{ key: 'manager', label: 'Yönetici onayı', kind: 'manager' }],
      plan: [
        { key: 'account', title: 'Kurumsal hesap ve e-posta', team: 'iam', done: 'Hesaplar açıldı' },
        { key: 'purchase', title: 'Ekipman satın al', team: 'procurement', done: 'Satın alma tamamlandı', when: { field: 'needs_purchase', equals: true } },
        { key: 'laptop', title: 'Bilgisayarı hazırla', team: 'itsupport', after: ['purchase'], done: 'Bilgisayar hazırlandı' },
        { key: 'deliver', title: 'Teslim ve zimmet', team: 'facilities', after: ['account', 'laptop'], done: 'Ekipman teslim edildi' },
      ],
      sla: { resolveHours: 120 },
    },
  },
  {
    key: 'offboarding',
    name: 'İşten çıkış',
    family: 'İşe giriş ve çıkış',
    product: 'corporate',
    team: 'hr',
    icon: 'logout',
    description: 'Kimlik, cihaz ve uygulama işleri ayrı sorumlulara gider. Ayrılışta açık oturum ve haklar kontrol edilir.',
    keywords: ['işten çıkış', 'ayrılış', 'ayrılan', 'hesap kapat', 'iade'],
    spec: {
      fields: [
        { key: 'employee', label: 'Ayrılan çalışan', type: 'user', required: true },
        { key: 'last_day', label: 'Son çalışma günü', type: 'date', required: true },
        { key: 'handover_to', label: 'Sahipliklerin devredileceği kişi', type: 'user' },
      ],
      plan: [
        { key: 'accounts', title: 'Hesapları kapat, oturumları sonlandır', team: 'iam', done: 'Hesaplar kapatıldı' },
        { key: 'apps', title: 'Uygulama yetkilerini kaldır', team: 'iam', done: 'Uygulama yetkileri kaldırıldı' },
        { key: 'device', title: 'Cihaz iadesi', team: 'facilities', done: 'Cihazlar iade alındı' },
      ],
      controls: [{ key: 'sessions', label: 'Açık oturum ve hak kontrolü', team: 'iam', expected: 'Açık oturum taraması bekleniyor' }],
      sla: { resolveHours: 48 },
    },
  },
  {
    key: 'purchase',
    name: 'Satın alma talebi',
    family: 'Satın alma',
    product: 'corporate',
    team: 'procurement',
    icon: 'cart',
    description: 'Tutar eşiği (50.000 TL) aşılırsa bütçe sahibi de onaylar.',
    keywords: ['satın alma', 'sipariş', 'lisans', 'tutar', 'teklif', 'fatura'],
    spec: {
      titleFrom: ['item'],
      fields: [
        { key: 'item', label: 'Ne alınacak?', type: 'text', required: true, scope: true },
        { key: 'amount', label: 'Tahmini tutar (TL)', type: 'number', min: 1, required: true, scope: true },
        { key: 'supplier', label: 'Önerilen tedarikçi', type: 'text' },
        { key: 'justification', label: 'Gerekçe', type: 'textarea', required: true },
      ],
      approvals: [
        { key: 'manager', label: 'Yönetici onayı', kind: 'manager' },
        { key: 'budget', label: 'Bütçe sahibi onayı', kind: 'role', role: 'budget_owner', risk: 'Tutar eşiği (50.000 TL) aşıldı', when: { field: 'amount', gt: 50000 } },
      ],
      plan: [
        { key: 'quotes', title: 'Teklif topla', team: 'procurement', done: 'Teklifler toplandı' },
        { key: 'order', title: 'Sipariş ver', team: 'procurement', after: ['quotes'], outputs: [{ key: 'po', label: 'Sipariş no' }], done: 'Sipariş verildi' },
      ],
      sla: { resolveHours: 240 },
    },
  },
  {
    key: 'risk-exception',
    name: 'Risk kabulü / zafiyet istisnası',
    family: 'Zafiyet ve istisna',
    product: 'infra',
    team: 'secops',
    icon: 'alert',
    description: 'Kapatılamayan bulgu için süreli istisna: yetkili kişi, telafi edici önlem ve bitiş tarihi.',
    keywords: ['zafiyet', 'istisna', 'risk', 'cve', 'bulgu', 'kabul'],
    spec: {
      titleFrom: ['finding'],
      fields: [
        { key: 'finding', label: 'Bulgu', type: 'text', required: true, scope: true },
        { key: 'asset_name', label: 'Etkilenen varlık', type: 'text', required: true, scope: true },
        { key: 'compensating_control', label: 'Telafi edici önlem', type: 'textarea', required: true, scope: true },
        { key: 'exception_end', label: 'İstisna bitişi', type: 'date', required: true, scope: true },
      ],
      approvals: [
        { key: 'manager', label: 'Yönetici onayı', kind: 'manager' },
        { key: 'ciso', label: 'Bilgi güvenliği yöneticisi: risk kabulü', kind: 'role', role: 'ciso', risk: 'Kapatılmamış zafiyet kabul ediliyor' },
      ],
      asset: { kind: 'risk_exception', nameFrom: 'finding', approved: { asset: 'asset_name' }, observed: {}, expiresFrom: 'exception_end', team: 'secops' },
    },
  },
  {
    key: 'cert-renewal',
    name: 'TLS sertifika yenileme',
    family: 'Sertifika ve sırlar',
    product: 'infra',
    team: 'platform',
    icon: 'certificate',
    description: 'Geçerli sürümün hedef serviste gözlenmesiyle kapanır. Gizli anahtar kasada kalır.',
    keywords: ['sertifika', 'tls', 'ssl', 'https', 'yenileme'],
    spec: {
      titleFrom: ['domain'],
      fields: [
        { key: 'service', label: 'Servis', type: 'text', required: true },
        { key: 'domain', label: 'Alan adı', type: 'text', required: true },
        { key: 'current_expiry', label: 'Mevcut bitiş', type: 'date', required: true },
      ],
      plan: [
        { key: 'renew', title: 'Sertifikayı yenile', team: 'platform', outputs: [{ key: 'new_expiry', label: 'Yeni bitiş tarihi' }], done: 'Sertifika yenilendi' },
        { key: 'deploy', title: 'Serviste doğrula', team: 'secops', after: ['renew'], done: 'Yeni sertifika serviste gözlendi' },
      ],
      controls: [{ key: 'observed', label: 'Geçerli sürüm serviste', team: 'secops', expected: 'Serviste yeni sertifika gözlemi bekleniyor' }],
    },
  },
  {
    key: 'general',
    name: 'Genel talep',
    family: 'Genel',
    product: 'infra',
    team: 'triage',
    icon: 'support',
    description: 'Hangi kalemin uyduğunu bilmiyorsanız. Genel inceleme ekibi doğru yere yönlendirir.',
    keywords: ['genel', 'soru', 'yardım', 'diğer'],
    spec: { fields: [] },
  },
  {
    key: 'lifecycle-removal',
    name: 'Süre sonu kaldırma',
    family: 'Yaşam sonu',
    product: 'infra',
    team: 'triage',
    icon: 'trash',
    description: 'Süresi dolan erişim, kural ya da kaynağın kaldırılması ve doğrulanması (otomatik açılır).',
    keywords: [],
    spec: {
      hidden: true,
      fields: [
        { key: 'asset_id', label: 'Varlık kimliği', type: 'text', required: true },
        { key: 'asset_label', label: 'Varlık', type: 'text', required: true },
        { key: 'team_key', label: 'Ekip', type: 'text' },
      ],
      plan: [{ key: 'remove', title: 'Kaldır ve doğrula', team: 'triage', done: 'Kaldırıldı ve doğrulandı', dueHours: 24 }],
      asset: { kind: 'retire', nameFrom: 'asset_label', approved: {}, observed: {}, team: 'triage' },
      sla: { resolveHours: 24 },
    },
  },
];

export const CONNECTORS = [
  { kind: 'vcenter', name: 'vCenter', status: 'ok', minutesAgo: 9, blind: 'Kapalı VM’lerin disk kullanımı okunmuyor' },
  { kind: 'directory', name: 'Dizin (LDAP / AD)', status: 'ok', minutesAgo: 14, blind: null },
  { kind: 'edr', name: 'EDR', status: 'ok', minutesAgo: 6, blind: null },
  { kind: 'siem', name: 'SIEM', status: 'degraded', minutesAgo: 190, blind: 'API kotası doldu; son 3 saatin ilk log olayları okunamadı' },
  { kind: 'backup', name: 'Yedekleme ürünü', status: 'ok', minutesAgo: 32, blind: null },
  { kind: 'firewall', name: 'Firewall yönetimi', status: 'not_configured', minutesAgo: null, blind: 'Bağlantı kurulmadı; kural kimlikleri ekiplerce elle giriliyor' },
];
