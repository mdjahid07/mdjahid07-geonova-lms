const menu=document.querySelector('#menu');
menu.onclick=()=>menu.setAttribute('aria-expanded',document.querySelector('nav').classList.toggle('open'));
document.querySelectorAll('nav a').forEach(a=>{if(a.pathname===location.pathname)a.setAttribute('aria-current','page')});
document.querySelectorAll('[data-print]').forEach(b=>b.onclick=()=>print());
const pay=document.querySelector('#pay');
if(pay)pay.onclick=()=>{
 const form=document.querySelector('#payment'),result=document.querySelector('#result');
 if(!window.Razorpay){result.textContent='Checkout could not load. Please try again.';return}
 const checkout=new Razorpay({key:pay.dataset.key,order_id:pay.dataset.order,name:'GeoNova Analytics LLP',
 handler:data=>{
 form.elements.razorpay_payment_id.value=data.razorpay_payment_id;
 form.elements.razorpay_signature.value=data.razorpay_signature;
 form.submit();
 },modal:{ondismiss:()=>result.textContent='Checkout closed. Check your dashboard before retrying.'}});
 checkout.on('payment.failed',()=>result.textContent='Payment failed. Check your account before retrying.');
 checkout.open();
};
