//! Live Windows hardware telemetry helper (RAM, CPU, GPU/VRAM, advisory tier).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareProfile {
    pub total_ram_gb: f64,
    pub available_ram_gb: f64,
    pub cpu_model: String,
    pub cpu_cores: usize,
    pub gpu_name: String,
    pub vram_gb: f64,
    pub tier_label: String,
}

pub fn assign_hardware_tier(total_ram_gb: f64, vram_gb: f64) -> String {
    let effective = total_ram_gb.max(vram_gb * 2.0);
    if effective >= 120.0 {
        "Tier 5 (128 GB+ Workstation)".to_string()
    } else if effective >= 60.0 {
        "Tier 4 (64 GB Creator)".to_string()
    } else if effective >= 30.0 {
        "Tier 3 (32 GB Enthusiast)".to_string()
    } else if effective >= 14.0 {
        "Tier 2 (16 GB Mainstream)".to_string()
    } else {
        "Tier 1 (8 GB Lightweight)".to_string()
    }
}

pub fn detect_hardware_profile() -> HardwareProfile {
    let cpu_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let ps = r#"
$cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
$cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1
$gpus = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'Microsoft Basic|Remote|Virtual' }
$bestGpu = $gpus | Sort-Object AdapterRAM -Descending | Select-Object -First 1
$vramBytes = if ($bestGpu -and $bestGpu.AdapterRAM) { [double]$bestGpu.AdapterRAM } else { 0 }
[PSCustomObject]@{
  totalRamGb = if ($cs) { [math]::Round($cs.TotalPhysicalMemory / 1GB, 2) } else { 8 }
  availRamGb = if ($os) { [math]::Round($os.FreePhysicalMemory / 1MB, 2) } else { 4 }
  cpuModel = if ($cpu) { "$($cpu.Name)".Trim() } else { "x86_64 CPU" }
  gpuName = if ($bestGpu) { "$($bestGpu.Name)".Trim() } else { "CPU Only" }
  vramGb = [math]::Round($vramBytes / 1GB, 2)
} | ConvertTo-Json -Compress
"#;
        let mut cmd = std::process::Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps])
            .creation_flags(0x0800_0000);
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                    let total_ram_gb = v["totalRamGb"].as_f64().unwrap_or(8.0);
                    let available_ram_gb = v["availRamGb"].as_f64().unwrap_or(4.0);
                    let cpu_model = v["cpuModel"]
                        .as_str()
                        .unwrap_or("x86_64 CPU")
                        .to_string();
                    let gpu_name = v["gpuName"].as_str().unwrap_or("CPU Only").to_string();
                    let vram_gb = v["vramGb"].as_f64().unwrap_or(0.0);
                    return HardwareProfile {
                        total_ram_gb,
                        available_ram_gb,
                        cpu_model,
                        cpu_cores,
                        gpu_name,
                        vram_gb,
                        tier_label: assign_hardware_tier(total_ram_gb, vram_gb),
                    };
                }
            }
        }
    }

    HardwareProfile {
        total_ram_gb: 8.0,
        available_ram_gb: 4.0,
        cpu_model: "CPU".to_string(),
        cpu_cores,
        gpu_name: "CPU Only".to_string(),
        vram_gb: 0.0,
        tier_label: assign_hardware_tier(8.0, 0.0),
    }
}
