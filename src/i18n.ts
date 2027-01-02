import * as vscode from "vscode";

const tr: Record<string, string> = {
    "Quick Actions": "Hızlı İşlemler",
    "Build": "Derle",
    "Compile firmware": "Firmware'i derle",
    "Build, Flash & Monitor": "Derle, Yükle ve İzle",
    "Run the complete device workflow": "Tüm cihaz akışını çalıştır",
    "Project": "Proje",
    "No project open": "Proje açık değil",
    "Open workspace": "Çalışma alanını aç",
    "Framework": "Altyapı",
    "Target chip": "Hedef yonga",
    "Create New Project": "Yeni Proje Oluştur",
    "Select Target": "Hedefi Seç",
    "Device": "Cihaz",
    "No serial port selected": "Seri port seçilmedi",
    "Serial port": "Seri port",
    "Select Serial Port": "Seri Portu Seç",
    "Flash Firmware": "Firmware Yükle",
    "Serial Monitor": "Seri Monitör",
    "Environment": "Ortam",
    "Rust toolchain": "Rust araç zinciri",
    "ESP-IDF ready": "ESP-IDF hazır",
    "ESP-IDF not configured": "ESP-IDF yapılandırılmadı",
    "Rust tools": "Rust araçları",
    "Toolchain status": "Araç zinciri durumu",
    "Check / Install Rust Tools": "Rust Araçlarını Kontrol Et / Kur",
    "Setup ESP-IDF": "ESP-IDF Ortamını Kur",
    "Run Diagnostics": "Tanılamayı Çalıştır",
    "Advanced": "Gelişmiş",
    "Clean Build": "Derleme Dosyalarını Temizle",
    "Build Configuration": "Derleme Yapılandırması",
    "Open Settings": "Ayarları Aç",
    "Workspace Files": "Çalışma Alanı Dosyaları",
    "No workspace folder is open": "Çalışma alanı klasörü açık değil",
    "Refresh Files": "Dosyaları Yenile",
    "Language": "Dil",
    "English": "İngilizce",
    "Turkish": "Türkçe",
    "System": "Sistem",
    "ESP-HAL · Rust": "ESP-HAL · Rust",
    "ESP-IDF · C/C++": "ESP-IDF · C/C++",
    "Select ESP target": "ESP hedefini seç",
    "Select serial port": "Seri portu seç",
    "No Port": "Port yok",
    "Rust Ready": "Rust hazır",
    "Rust Not Ready": "Rust hazır değil",
    "IDF Ready": "IDF hazır",
    "IDF Not Ready": "IDF hazır değil",
    "Building Rust": "Rust derleniyor",
    "Building": "Derleniyor",
    "Flashing": "Firmware yükleniyor",
    "Cleaning": "Temizleniyor",
    "Browse Components": "Bileşenlere Göz At",
    "Open Unified Marketplace": "Birleşik Mağazayı Aç",
    "Browse & Manage": "Göz At ve Yönet",
    "ESP-IDF SDK Versions": "ESP-IDF SDK Sürümleri",
    "Python Runtime Versions": "Python Çalışma Zamanı Sürümleri",
    "Toolchains and Build Tools": "Araç Zincirleri ve Derleme Araçları",
    "Check for Component Updates": "Bileşen Güncellemelerini Denetle",
    "Installed Environment Versions ({0})": "Yüklü Ortam Sürümleri ({0})",
    "Installed Components ({0})": "Yüklü Bileşenler ({0})",
    "ESP-IDF SDK": "ESP-IDF SDK",
    "Python Runtimes": "Python Çalışma Zamanları",
    "ESP-IDF Managed Tools": "ESP-IDF Yönetilen Araçları",
    "No installed versions": "Yüklü sürüm yok",
    "Active version": "Etkin sürüm",
    "Manage Versions": "Sürümleri Yönet",
    "Environment inventory unavailable": "Ortam envanteri kullanılamıyor",
    "Installed": "Yüklü",
    "Check for Updates": "Güncellemeleri Denetle",
    "Update All Components": "Tüm Bileşenleri Güncelle",
    "Could not read component lock file": "Bileşen kilit dosyası okunamadı",
    "No components installed": "Yüklü bileşen yok",
    "Open an ESP-IDF project": "Bir ESP-IDF projesi açın",
    "Marketplace": "Mağaza",
    "Installed ({0})": "Yüklü ({0})",
    "Add to Application": "Uygulamaya Ekle",
    "Check / Update": "Denetle / Güncelle",
    "Rollback to {0}": "{0} sürümüne geri dön",
    "Uninstall": "Kaldır",
    "{0} saved": "{0} kayıtlı sürüm",
};

export function t(message: string, ...args: Array<string | number>): string {
    const language = vscode.workspace
        .getConfiguration("espNative")
        .get<string>("language", "en");

    if (language === "tr") {
        const translated = tr[message] ?? message;
        return translated.replace(/\{(\d+)\}/g, (match, index: string) =>
            args[Number(index)] === undefined ? match : String(args[Number(index)])
        );
    }
    if (language === "system") {
        return vscode.l10n.t(message, ...args);
    }
    return message;
}
