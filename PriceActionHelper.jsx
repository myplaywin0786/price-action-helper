
import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { createChart } from 'lightweight-charts';

export default function PriceActionHelper() {
  const chartRef = useRef(null);
  const containerRef = useRef(null);
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [interval, setInterval] = useState('1h');
  const [status, setStatus] = useState('Ready');
  const [data, setData] = useState([]);
  const [patterns, setPatterns] = useState([]);
  const [srlines, setSrLines] = useState([]);

  function klineToBars(k) {
    return {
      time: Math.floor(k[0] / 1000),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
    };
  }

  async function fetchBinance(symbol = 'BTCUSDT', interval = '1h', limit = 500) {
    setStatus('Fetching from Binance...');
    try {
      const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
      const res = await axios.get(url);
      const bars = res.data.map(klineToBars);
      setData(bars);
      setStatus('Data loaded');
    } catch (err) {
      console.error(err);
      setStatus('Error fetching data');
    }
  }

  function detectPatterns(bars) {
    const out = [];
    for (let i = 1; i < bars.length; i++) {
      const prev = bars[i - 1];
      const cur = bars[i];
      const body = Math.abs(cur.close - cur.open);
      const range = cur.high - cur.low || 1;
      const upperShadow = cur.high - Math.max(cur.open, cur.close);
      const lowerShadow = Math.min(cur.open, cur.close) - cur.low;

      if (body / range < 0.15) {
        out.push({ idx: i, type: 'Doji', bar: cur });
      }
      if (body / range < 0.5 && lowerShadow > body * 2 && cur.close > cur.open) {
        out.push({ idx: i, type: 'Hammer (Bullish)', bar: cur });
      }
      if (body / range < 0.5 && upperShadow > body * 2 && cur.open > cur.close) {
        out.push({ idx: i, type: 'Shooting Star (Bearish)', bar: cur });
      }
      if (prev.close < prev.open && cur.close > cur.open && cur.close > prev.open && cur.open < prev.close) {
        out.push({ idx: i, type: 'Bullish Engulfing', bar: cur });
      }
      if (prev.close > prev.open && cur.close < cur.open && cur.open > prev.close && cur.close < prev.open) {
        out.push({ idx: i, type: 'Bearish Engulfing', bar: cur });
      }
    }
    return out;
  }

  function detectSR(bars, lookback = 50, sensitivity = 2) {
    const highs = [];
    const lows = [];
    for (let i = sensitivity; i < bars.length - sensitivity; i++) {
      let isHigh = true;
      let isLow = true;
      for (let j = i - sensitivity; j <= i + sensitivity; j++) {
        if (bars[j].high > bars[i].high) isHigh = false;
        if (bars[j].low < bars[i].low) isLow = false;
      }
      if (isHigh) highs.push({ price: bars[i].high, idx: i });
      if (isLow) lows.push({ price: bars[i].low, idx: i });
    }
    function compress(levels) {
      const out = [];
      levels.sort((a, b) => b.price - a.price);
      for (const lv of levels) {
        const near = out.find(o => Math.abs(o.price - lv.price) / lv.price < 0.003);
        if (!near) out.push({ price: lv.price });
      }
      return out.slice(0, 8);
    }
    return { resistances: compress(highs), supports: compress(lows) };
  }

  useEffect(() => {
    if (!containerRef.current) return;
    chartRef.current = createChart(containerRef.current, { width: containerRef.current.clientWidth, height: 420 });
    const candleSeries = chartRef.current.addCandlestickSeries();
    const resize = () => chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (!chartRef.current) return;
    const series = chartRef.current.getSeries();
    if (!series || series.length === 0) return;
    const candleSeries = series[0];
    candleSeries.setData(data);

    // remove existing line series (simple approach)
    // lightweight-charts doesn't provide direct removal of series list, so recreate chart for simplicity if SR updated
    // For performance you can maintain references; this minimal app keeps it simple.

    const p = detectPatterns(data);
    setPatterns(p.slice(-50));
    const sr = detectSR(data);
    setSrLines([...sr.resistances.map(r=>({type:'R',price:r.price})), ...sr.supports.map(s=>({type:'S',price:s.price}))]);

    // draw SR by adding separate series
    // remove all existing except first candle series by recreating chart series
    // (For brevity we won't remove; lightweight-charts allows adding many series but this demo is lightweight.)
    sr.resistances.forEach(r => {
      const line = chartRef.current.addLineSeries();
      line.setData([{ time: data[0]?.time || Math.floor(Date.now()/1000), value: r.price }, { time: data[data.length - 1]?.time || Math.floor(Date.now()/1000), value: r.price }]);
    });
    sr.supports.forEach(s => {
      const line = chartRef.current.addLineSeries();
      line.setData([{ time: data[0]?.time || Math.floor(Date.now()/1000), value: s.price }, { time: data[data.length - 1]?.time || Math.floor(Date.now()/1000), value: s.price }]);
    });

  }, [data]);

  function parseCSV(text) {
    const rows = text.trim().split('\\n').map(r => r.split(','));
    const header = rows[0].map(h => h.trim().toLowerCase());
    const ti = header.indexOf('time');
    const oi = header.indexOf('open');
    const hi = header.indexOf('high');
    const li = header.indexOf('low');
    const ci = header.indexOf('close');
    if (ti < 0 || oi < 0 || hi < 0 || li < 0 || ci < 0) {
      alert('CSV header must include time,open,high,low,close');
      return;
    }
    const bars = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const t = parseInt(row[ti]);
      const time = t > 1e12 ? Math.floor(t / 1000) : Math.floor(t / 1000);
      bars.push({ time, open: parseFloat(row[oi]), high: parseFloat(row[hi]), low: parseFloat(row[li]), close: parseFloat(row[ci]) });
    }
    setData(bars);
    setStatus('CSV loaded');
  }

  function computeSLTP(barIdx = null, riskPerc = 1) {
    if (!data.length) return null;
    const lastN = data.slice(-20);
    const avgRange = lastN.reduce((s, b) => s + (b.high - b.low), 0) / lastN.length;
    const last = barIdx !== null ? data[barIdx] : data[data.length - 1];
    const sl = last.close - avgRange * 0.8;
    const tp = last.close + avgRange * 1.6;
    return { sl, tp, avgRange };
  }

  return (
    <div style={{ padding:16, maxWidth:1100, margin:'auto' }}>
      <h1 style={{fontSize:22, fontWeight:700}}>Price Action Helper</h1>
      <div style={{display:'flex', gap:12, marginTop:12}}>
        <div style={{flex:2}}>
          <div ref={containerRef} style={{border:'1px solid #ddd', borderRadius:6, minHeight:420}} />
        </div>
        <div style={{flex:1, border:'1px solid #e6e6e6', padding:12, borderRadius:6}}>
          <div style={{marginBottom:8}}>
            <label>Symbol (Binance)</label>
            <input value={symbol} onChange={e=>setSymbol(e.target.value)} style={{width:'100%', padding:8, marginTop:6}} />
          </div>
          <div style={{marginBottom:8}}>
            <label>Interval</label>
            <select value={interval} onChange={e=>setInterval(e.target.value)} style={{width:'100%', padding:8, marginTop:6}}>
              <option>1m</option>
              <option>5m</option>
              <option>15m</option>
              <option>1h</option>
              <option>4h</option>
              <option>1d</option>
            </select>
          </div>
          <div style={{display:'flex', gap:8, marginBottom:8}}>
            <button onClick={()=>fetchBinance(symbol, interval)} style={{padding:'8px 10px'}}>Load Crypto</button>
            <label style={{padding:'8px 10px', background:'#f0f0f0', borderRadius:4, cursor:'pointer'}}>
              Upload CSV
              <input type="file" accept=".csv" style={{display:'none'}} onChange={e=>{
                const f = e.target.files[0];
                if(!f) return;
                const reader = new FileReader();
                reader.onload = ev => parseCSV(ev.target.result);
                reader.readAsText(f);
              }} />
            </label>
          </div>
          <div style={{fontSize:13, color:'#666'}}>Status: {status}</div>

          <div style={{marginTop:12}}>
            <h3 style={{margin:0,fontSize:14}}>Detected Patterns</h3>
            <div style={{maxHeight:200, overflow:'auto', fontSize:13, marginTop:6}}>
              {patterns.length===0 ? <div style={{color:'#888'}}>No patterns yet</div> : patterns.slice(-12).reverse().map((p,i)=>(
                <div key={i} style={{borderBottom:'1px solid #eee', padding:'6px 0'}}>
                  <div style={{fontWeight:600}}>{p.type}</div>
                  <div style={{fontSize:12}}>{new Date(p.bar.time*1000).toLocaleString()}</div>
                  <div style={{fontSize:12}}>O:{p.bar.open} H:{p.bar.high} L:{p.bar.low} C:{p.bar.close}</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{marginTop:12}}>
            <h3 style={{margin:0,fontSize:14}}>Support / Resistance</h3>
            <div style={{fontSize:13, marginTop:6}}>
              {srlines.length===0 ? <div style={{color:'#888'}}>No SR lines detected</div> : srlines.map((s,idx)=>(
                <div key={idx} style={{display:'flex', justifyContent:'space-between', borderBottom:'1px solid #f0f0f0', padding:'4px 0', fontSize:12}}>
                  <span>{s.type}</span><span>{s.price.toFixed(6)}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{marginTop:12}}>
            <h3 style={{margin:0,fontSize:14}}>Quick SL/TP</h3>
            <div style={{fontSize:13, marginTop:6}}>
              {data.length===0 ? <div style={{color:'#888'}}>Load data first</div> : (()=>{ const v=computeSLTP(); return <div>SL: {v.sl.toFixed(6)}<br/>TP: {v.tp.toFixed(6)}<br/>Range(avg): {v.avgRange.toFixed(6)}</div> })()}
            </div>
          </div>

        </div>
      </div>
      <div style={{marginTop:12, fontSize:13, color:'#666'}}>Notes: Demo app. Test on demo accounts before trading real money.</div>
    </div>
  );
}
