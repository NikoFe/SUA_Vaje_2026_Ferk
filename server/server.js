const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const app = express();
const path = require("path");
//const session = require ("express-session");
const jwt = require('jsonwebtoken');
const  cookieParser =require('cookie-parser');


app.use(cookieParser());
app.use(express.json());
app.use(cors())

app.set('view engine', 'ejs');
app.set("views", path.join(__dirname, "public"));

if (process.env.NODE_ENV === 'test') {
  require('dotenv').config({ path: './.env.test' });
} else {
  require('dotenv').config();
}

  
const STORE_SERVICE_URL =
  process.env.STORE_SERVICE_URL || "http://localhost:3001";
const USER_SERVICE_URL =
  process.env.USER_SERVICE_URL || "http://localhost:3002";
const PAYMENT_SERVICE_URL =
  process.env.PAYMENT_SERVICE_URL || "http://localhost:3003";
const NOTIFICATION_SERVICE_URL =
  process.env.NOTIFICATION_SERVICE_URL || "http://localhost:3004";

const AUTH_COOKIE_NAME = "access_token";
const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 3 * 60 * 1000,
};

//add the token to the request header when fetching endpoints ro
function fetchService(req, url, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = req.cookies && req.cookies[AUTH_COOKIE_NAME];
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return fetch(url, { ...options, headers });
}


function authenticateTokenCookie(req, res, next) {

  const token = req.cookies && req.cookies[AUTH_COOKIE_NAME];

  if (!token) {
    return res.status(401).json({
      error: "Please sign in first"
    });
  }

  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is not configured");
    return res.status(500).json({
      error: "Authentication is not configured"
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { algorithms: ["HS256"] }
    );
  } catch (error) {
    res.clearCookie(AUTH_COOKIE_NAME, {
      secure: AUTH_COOKIE_OPTIONS.secure,
      sameSite: AUTH_COOKIE_OPTIONS.sameSite,
      path: AUTH_COOKIE_OPTIONS.path,
    });
    return res.status(401).json({
      error: "Invalid or expired token"
    });
  }

  if (!decoded || typeof decoded !== "object" || !decoded.sub) {
    res.clearCookie(AUTH_COOKIE_NAME, {
      secure: AUTH_COOKIE_OPTIONS.secure,
      sameSite: AUTH_COOKIE_OPTIONS.sameSite,
      path: AUTH_COOKIE_OPTIONS.path,
    });
    return res.status(401).json({
      error: "Invalid or expired token"
    });
  }

  req.user = decoded;
  return next();
}


app.use(express.static(path.join(__dirname, "public")));


///////////////
///////////////
////ROUTES


app.get("/", (req, res) => {
 // res.render("index");
  res.render("login");
});

app.get("/store", /*authenticateTokenCookie,*/ (req, res) => {

       res.render("store");

});
app.get('/create', authenticateTokenCookie, async(req, res) => {
     res.render("create");

})

app.get('/login', async(req, res) => {
     res.render("login");

})


app.get('/register', async(req, res) => {
     res.render("register");

})

app.get("/single_product/:id",  /*authenticateTokenCookie,*/ (req, res) => {

       id= parseInt(req.params.id)
       res.render("product", {id_param: id});
});

app.get("/payment", authenticateTokenCookie, (req, res) => {

       const id = Number.parseInt(req.user.sub, 10);
       res.render("payment", {id_param: id});
});

app.get("/profile", authenticateTokenCookie, (req, res) => {
 console.log("PROFILE ID: ", req.user.sub );

  return res.render("profile", { user_id: req.user.sub });
});


////////////////////////////////////////////////////////VALIDATE
app.post("/validate", async (req, res) => {
  try {
    const response = await fetch(`${USER_SERVICE_URL}/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req.body),
    });

    if (!response.ok) {
      if (response.status === 401) {
        res.clearCookie(AUTH_COOKIE_NAME, {
          secure: AUTH_COOKIE_OPTIONS.secure,
          sameSite: AUTH_COOKIE_OPTIONS.sameSite,
          path: AUTH_COOKIE_OPTIONS.path,
        });
        return res.status(401).json({ message: "Invalid username or password" });
      }
      return res.status(502).send("Authentication service unavailable");
    }
  //*** 
    const token = await response.json();
    if (typeof token !== "string" || token.length === 0) {
      return res.status(401).json({ message: "Invalid username or password" });
    }

    let claims;
    try {
      claims = jwt.verify(token, process.env.JWT_SECRET, {
        algorithms: ["HS256"],
      });
    } catch (error) {
      console.error("Authentication service returned an invalid JWT:", error);
      return res.status(502).json({ message: "Authentication service returned an invalid token" });
    }

    if (!claims || typeof claims !== "object" || !claims.sub) {
      return res.status(502).json({ message: "Authentication token has no subject" });
    }

    //send cookie to client
    const tokenMaxAge = Number.isFinite(claims.exp)
      ? Math.max(claims.exp * 1000 - Date.now(), 0)
      : AUTH_COOKIE_OPTIONS.maxAge;
    res.cookie(AUTH_COOKIE_NAME, token, {
      ...AUTH_COOKIE_OPTIONS,
      maxAge: tokenMaxAge,
    });
    return res.send("OK");
  } catch (error) {
    console.error("Error contacting User Service:", error);
    return res.status(502).send("Authentication service unavailable");
  }
});
////////////////////////////////////////////////////////USER
app.get('/update/:id'/**/,authenticateTokenCookie, async (req, res) => {
    const productId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(productId)) {
        return res.status(400).send("Invalid product ID");
    }

    try {
        const response = await fetchService(req, `${STORE_SERVICE_URL}/${productId}`);
        if (!response.ok) {
            return res.status(response.status).send("Failed to load product");
        }

        const products = await response.json();
        if (!products.length) {
            return res.status(404).send("Product not found");
        }

        res.render("update", { product: products[0] });
    } catch (error) {
        console.error("Error loading product for update:", error);
        res.status(502).send("Store service unavailable");
    }
});



//////////////////////////////////////
//////////////////////////////////////
///////////STORE ROUTE

app.get('/store/products'/**/,authenticateTokenCookie, async (req, res) => {
    try {
        // Send a request to the Store REST Service

        console.log("FETCH STRING: "+`${STORE_SERVICE_URL}/` );
        const response = await fetchService(req, `${STORE_SERVICE_URL}/`);

        // Check whether the request succeeded
        if (!response.ok) {
            return res.status(response.status).json({
                error: 'Store service request failed'
            });
        }

        // Convert the response body into JavaScript objects
        const products = await response.json();

    //    console.log('123 PRODUCTS:', products);

        // Return the JSON data to the browser
        res.json(products);

    } catch (error) {
        console.error('Error contacting Store Service:', error);

        res.status(502).json({
            error: 'Store service unavailable'
        });
    }
});


app.get("/single_product/:id/information"/**/,authenticateTokenCookie, async (req, res) => {

         id= parseInt(req.params.id)
        const response = await fetchService(req, `${STORE_SERVICE_URL}/${id}`);

        // Convert the response body into JavaScript objects
        const products = await response.json();

      //  console.log('123 PRODUCTS:', products);

        // Return the JSON data to the browser
        res.status(response.status).json(products);

});


app.delete("/single_product/:id"/**/,authenticateTokenCookie, async (req, res) => {

      //*** 

  if (!req.user.sub) {
    return res.status(401).json({ error: "Invalid token, Please sign in first" });
  }

  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return res.status(400).json({ error: "A valid product ID is required" });
  }

  try {
    const response = await fetchService(req, `${STORE_SERVICE_URL}/${productId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: req.user.sub }),
    });
    const result = await response.json();
    return res.status(response.status).json(result);
  } catch (error) {
    console.error("Error deleting product:", error);
    return res.status(502).json({ error: "Store service unavailable" });
  }
});

app.get('/store/products/:id'/**/,authenticateTokenCookie, async (req, res) => {
    id= parseInt(req.params.id);

    }  )


app.post('/store/products'/**/,authenticateTokenCookie, async(req, res) => {

   if (!req.user.sub) {
     console.log("ERROR!, USER NOT SIGNED IN!");
     return res.status(403).json({ error: "Please sign in first" });
   }

    try {
        const response = await fetchService(req, `${STORE_SERVICE_URL}/${encodeURIComponent(req.user.sub)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(req.body)
        });

        const result = await response.json();
        return res.status(response.status).json(result);
    } catch (error) {
        console.error('Error creating product:', error);
        return res.status(502).json({ error: 'Store service unavailable' });
    }
});

app.put('/store/products/:id'/**/,authenticateTokenCookie, async (req, res) => {

    console.log("UPDATE!!!!!!!!");

   if (!req.user.sub) {
     console.log("ERROR!, USER NOT SIGNED IN!");
     return res.status(403).json({ error: "Please sign in first" });
   }

    id= parseInt(req.params.id);

    try {
        const response = await fetchService(req, `${STORE_SERVICE_URL}/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
         //   body: JSON.stringify(req.body)

         body: JSON.stringify({ ...req.body, user_id: req.user.sub })

        });
        console.log("BBBBBBBBB")

        const result = await response.json();
        res.status(response.status).json(result);
    } catch (error) {
        console.error('Error updating product:', error);
        res.status(502).json({ error: 'Store service unavailable' });
    }



});


app.get("/comments/"/**/,authenticateTokenCookie, async (req, res) => {
    try {
        const response = await fetchService(req, `${STORE_SERVICE_URL}/comments`);
        const result = await response.json();
        res.status(response.status).json(result);
    } catch (error) {
        console.error('Error loading comments:', error);
        res.status(502).json({ error: 'service unavailable' });
    }
});

app.get("/comments/:id"/**/,authenticateTokenCookie, async (req, res) => {
    try {
        const response = await fetchService(req, `${STORE_SERVICE_URL}/comments/${encodeURIComponent(req.params.id)}`
        );
        const result = await response.json();
        res.status(response.status).json(result);
    } catch (error) {
        console.error('Error loading comments:', error);
        res.status(502).json({ error: 'service unavailable' });
    }
});



app.post('/comments'/**/,authenticateTokenCookie, async(req, res) => {
    const userId =req.user.sub;
    const username=req.user.name;
    //const { userId, username } = req.session;

      //*** 
    if (!userId || !username) {
        return res.status(401).json({ error: 'Please log in to create a comment, Invalid token' });
    }

    try {
        const response = await fetchService(req, `${STORE_SERVICE_URL}/comments`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_id: req.body.product_id,
                comment: req.body.comment,
                created_at: req.body.created_at,
                userId,
                username
            })
        });
      //  const result = await response.json();
       res.status(response.status).send("COMMENT CREATED!");
    } catch (error) {
        console.error('Error creating comment:', error);
        res.status(502).json({ error: 'service unavailable' });
    }
});

app.put('/comments/:id'/**/,authenticateTokenCookie, async (req, res) => {

    console.log ("COMMENTS IDIDIDIDID: ",req.params.id );

    try {
      //  const response = await fetchService(req, `${STORE_SERVICE_URL}/comments/${encodeURIComponent(req.params.id)}`, {
            const response = await fetchService(req, `${STORE_SERVICE_URL}/comments/${req.params.id}`, {
      method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...req.body, user_id: req.user.sub })
        });
        const result = await response.json();
        res.status(response.status).json(result);
    } catch (error) {
        console.error('Error updating comment:', error);
        res.status(502).json({ error: 'service unavailable' });
    }
});


app.delete("/comments/:id"/**/,authenticateTokenCookie, async (req, res) => {

         id= parseInt(req.params.id);
  //     console.log("REQ_BODY:  ", req.body );

        console.log("DELETE USER ID: ", req.user.sub );

   try {
        const response = await fetchService(req, `${STORE_SERVICE_URL}/comments/${id}`, {
          method: "DELETE",
          headers: { 'Content-Type': 'application/json' },

      //   body: JSON.stringify ({user_id: req.user.sub })
            body: JSON.stringify ({user_id: req.user.sub})
        });

        const result = await response.json();
        res.status(response.status).json(result);

    } catch (error) {
        console.error("Error deleting comment:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }

    //    console.log('SERVER DELETE response:', response);


});
//////////////////////////////////////////////////////
//////////////////////////////////////////////////////
             //USER SERVICE//
//////////////////////////////////////////////////////

app.get("/user/cart"/**/,authenticateTokenCookie, async (req, res) => {
    //*** 
    const userId = req.user.sub;
    if (!userId) {
        return res.status(401).json({ error: "Please log in to view your cart" });
    }

    try {
        const response = await fetchService(req,`${USER_SERVICE_URL}/cart/${encodeURIComponent(userId)}`);
        const result = await response.json();
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error loading cart:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});



  //CREATING user
app.post("/user/create", async(req,res) => {

        const response = await fetchService(req,`${USER_SERVICE_URL}/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(req.body)
        });
      //  const result = await response.json();


            if (!response.ok) {
      return res.status(502).send("user already exists");
    }

      //console.log("RRRRRRRRR: ", req.body);
    else{

        /*
       req.user.sub = req.body.id;
       req.session.username = req.body.username;
       req.session.email = req.body.email;
       */
     //  res.json({id: req.body.id, username: req.body.username}); 
     res.status(200).send("OK");

    }
   



       

})


app.get("/user/:id"/**/,authenticateTokenCookie, async(req,res) => {  //*** */
    const id = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
        return res.status(400).json({ error: "Invalid user ID" });
    }

    try {
        const response = await fetchService(req,`${USER_SERVICE_URL}/${id}`);
        const user = await response.json();
        return res.status(response.status).json(user);
    } catch (error) {
        console.error("Error loading user:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});


app.put("/user/cart"/**/,authenticateTokenCookie, async (req, res) => {
    //*** 
   const userId = req.user.sub;
   // const { userId } = req.session;
    if (!userId) {
        return res.status(401).json({ error: "Please log in to update your cart" });
    }

    console.log("UUUUUUUUSER user_id: ", userId);
    console.log("UUUUUUUUSER product_id: ", req.body.product_id);
    console.log("UUUUUUUUSER amount: ", req.body.amount);

    try {
        const response = await fetchService(req,
            `${USER_SERVICE_URL}/cart`,
            {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...req.body, user_id: userId })
            }
        );
        console.log("CART UPDATE RESULT: ",response );
        const result = await response.json();
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error updating cart:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});


app.put("/user/:id"/**/,authenticateTokenCookie, async(req,res) => {

    console.log("USER UPDATE!");
    const id = Number.parseInt(req.params.id, 10);
    console.log("IIID!: ",id);
    console.log("USERNAME: ", req.body.username);
    console.log("EMAIL: ", req.body.email);
    console.log("PASSWORD: ", req.body.password);

    if (Number.isNaN(id)) {
        return res.status(400).json({ error: "Invalid user ID" });
    }

    try {
        const response = await fetchService(req,`${USER_SERVICE_URL}/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(req.body)
        });



        const updated_user = await response.json();
        return res.status(response.status).json(updated_user);
    } catch (error) {
        console.error("Error loading user:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});


/////////////////////////////
/////////USER CART//////////


app.post("/user/cart"/**/,authenticateTokenCookie, async (req, res) => {
    //*** 
    //const { userId } = req.session;
   const userId = req.user.sub;

    if (!userId) {
        return res.status(401).json({ error: "Please log in to add items to your cart" });
    }

    try {
        const response = await fetchService(req,`${USER_SERVICE_URL}/cart`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...req.body, user_id: userId })
        });

        const result = await response.text();
        if (!response.ok) {
            return res.status(response.status).send(result || "Unable to add cart item");
        }

        return res.status(response.status).send(result || "OK");
    } catch (error) {
        console.error("Error adding cart item:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});

app.delete("/user/cart/single/:id"/**/,authenticateTokenCookie, async (req, res) => {
    console.log("REMOVING ITEM FROM THE CART!");
    //const { userId } = req.session;
    const id = Number.parseInt(req.params.id);
 

    if (Number.isNaN(id)) {
        return res.status(400).json({ error: "Invalid cart item ID" });
    }

    try {
        const response = await fetchService(req,

         `${USER_SERVICE_URL}/cart/single/${encodeURIComponent(id)}`,
            {
            method: "DELETE"
            }
            /*
            `USER_SERVICE_URL/cart/${id}?user_id=${encodeURIComponent(userId)}`,
            {
            method: "DELETE"
            */
        );

        const result = await response.json();
        if (!response.ok) {
            return res.status(response.status).json(result);
        }

        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error deleting cart item:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});





app.delete("/user/cart/:id"/**/,authenticateTokenCookie, async (req, res) => {

    console.log("CLEARING THE CART!");
    //const { userId } = req.session;
    const userId = req.user.sub;
    const id = Number.parseInt(req.params.id, 10);

    //*** 
    if (!userId) {
        return res.status(401).json({ error: "Please log in to delete cart items" });
    }
    if (Number.isNaN(id)) {
        return res.status(400).json({ error: "Invalid cart item ID" });
    }

    try {
        const response = await fetchService(req,

         `${USER_SERVICE_URL}/cart/${encodeURIComponent(userId)}`,
            {
            method: "DELETE"
            }
            /*
            `USER_SERVICE_URL/cart/${id}?user_id=${encodeURIComponent(userId)}`,
            {
            method: "DELETE"
            */
        );

        const result = await response.json();
        if (!response.ok) {
            return res.status(response.status).json(result);
        }

        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error deleting cart item:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});



app.delete("/user/cart/"/**/,authenticateTokenCookie, async (req, res) => {
    //*** 
   // const { userId } = req.session;
    const userId = req.user.sub;

    if (!userId) {
        return res.status(401).json({ error: "Please log in to delete your cart" });
    }

    try {
        const response = await fetchService(req,
            `${USER_SERVICE_URL}/cart/all/${encodeURIComponent(userId)}`,
            {
            method: "DELETE"
            }
        );


        if (!response.ok) {
         //   return res.status(response.status).json(result);
         return res.send({message: "ERROR!"});
        }
        
         return res.send({message: "everything was deleted!"});
       // return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error deleting cart:", error);
        return res.status(502).json({ error: "User service unavailable" });
    }
});


 /////////////////////////////
 /////////////////////////////
 /////////////////////////////
 PAYMENT:

 app.post("/receipt"/**/,authenticateTokenCookie, async (req, res) => {
    //*** 
     if (!req.user.sub) {
         return res.status(401).json({ error: "Please log in to check out" });
     }

     console.log("USER ID: ", req.user.sub);



     try {


    const response = await fetchService(req, `${PAYMENT_SERVICE_URL}/receipt/`+ req.user.sub, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
     // body: JSON.stringify({ user_id: req.user.sub }),
    });

    console.log("POST POST POST RESPONSE: ", response)
    //const result = await response.json();
         const result = await response.json();

              console.log("RESULT: ", result)
         return res.status(response.status).json(result);
     } catch (error) {
         console.error("Error contacting payment service:", error);
         return res.status(502).json({ error: "Payment service unavailable" });
     }
 });


 app.post("/receipt_item"/**/,authenticateTokenCookie, async (req, res) => {
    try {

        
    const response = await fetchService(req, `${PAYMENT_SERVICE_URL}/receipt_item`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
        product_id: req.body.product_id,
        receipt_id: req.body.receipt_id,
        amount: req.body.amount
            })
     // body: JSON.stringify({ user_id: req.user.sub }),
    });
        const result = await response.json();
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting payment service for receipt item:", error);
        return res.status(502).json({ error: "Payment service unavailable" });
    }
 });

 app.post("/shipment"/**/,authenticateTokenCookie, async (req, res) => {

    console.log("USER SESSION: ", req.user.sub );
    try {

        const response = await fetchService(req, `${PAYMENT_SERVICE_URL}/shipment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
            user_id: req.user.sub,
            receipt_id: req.body.receipt_id,
                })
        // body: JSON.stringify({ user_id: req.user.sub }),
        });

        const result = await response.json();
        console.log("SHIPMENT RESULT: ",result );
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting payment service for receipt item:", error);
        return res.status(502).json({ error: "Payment service unavailable" });
    }
 });


 app.get("/shipment/"/**/,authenticateTokenCookie, async (req, res) => {


        console.log("SESSION ID: ",req.user.sub );
       const response = await fetchService(req, `${PAYMENT_SERVICE_URL}/shipment/`+req.user.sub);

        const result = await response.json();
        console.log("SHIPMENT GET RESULT: ",result );
        return res.status(response.status).json(result);

 });

app.put("/shipment/:shipment_id"/**/,authenticateTokenCookie, async (req, res) => {
    const shipment_id = Number(req.params.shipment_id);
    if (!Number.isSafeInteger(shipment_id) || shipment_id <= 0) {
        return res.status(400).json({ error: "Invalid shipment ID" });
    }

    try {
        const response = await fetchService(req,
            `${PAYMENT_SERVICE_URL}/shipment/${encodeURIComponent(shipment_id)}`,
            {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...req.body, user_id: req.user.sub })
            }
        );
        const result = await response.json();
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting payment service to update shipment:", error);
        return res.status(502).json({ error: "Payment service unavailable" });
    }
});


  app.delete("/shipment/cancel/:shipment_id"/**/,authenticateTokenCookie, async(req, res)=>{
    console.log("CALLING SHIPMENT CANCEL");
   
    const shipment_id = Number(req.params.shipment_id);
    if (!Number.isSafeInteger(shipment_id) || shipment_id <= 0) {
        return res.status(400).json({ error: "Invalid shipment ID" });
    }
    console.log("ShipmentId:", shipment_id);
    console.log("req.user.sub:",req.user.sub );

    try {

       const urlstring = `${PAYMENT_SERVICE_URL}/shipment/cancel/${encodeURIComponent(shipment_id)}`;
       console.log("urlstring: ",urlstring);
       const response = await fetchService(req,
         `${PAYMENT_SERVICE_URL}/shipment/cancel/${encodeURIComponent(shipment_id)}/`/*+req.user.sub*/,
        {
              method: "DELETE",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({user_id: req.user.sub})
        // body: JSON.stringify({ user_id: req.user.sub }),
        });


        const result = await response.json();
        console.log("SHIPMENT DELETE RESULT: ",result );
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting payment service to cancel shipment:", error);
        return res.status(502).json({ error: "Payment service unavailable" });
    }
  })

  app.delete("/shipment"/**/,authenticateTokenCookie, async(req, res)=>{
    console.log( "DELETING EXPIRED");
   

       const response = await fetchService(req, `${PAYMENT_SERVICE_URL}/shipment`,
        {
              method: "DELETE",
        });

       const result = await response.json();
        console.log("SHIPMENT DELETE RESULT: ",result );
        return res.status(response.status).json(result);
  })



  app.put("/shipment/restart/:shipment_id"/**/,authenticateTokenCookie, async (req, res)=>{

    //const shipment_id = req.body.shipment_id;
    const shipment_id = Number(req.params.shipment_id);
    console.log("RESTART SHIPMENT ID: ", shipment_id);
        const response = await fetchService(req,
           // `${PAYMENT_SERVICE_URL}/shipment/restart/${encodeURIComponent(shipment_id)}`,
           `${PAYMENT_SERVICE_URL}/shipment/restart/${shipment_id}`,
            { method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({user_id: req.user.sub})
             }
        );

        const result = await response.json();
        console.log("SHIPMENT RESTART RESULT: ",result );
        return res.status(response.status).json(response);
  })

// add user_id later
  app.get("/receipts/"/**/,authenticateTokenCookie, async (req, res)=>{
    //*** 
    if (!req.user.sub) {
        return res.status(401).json({ error: "Please log in to view receipts" });
    }

    console.log("GETTING RECEIPTS FOR USER WITH ID: ", req.user.sub);
    try {
        const response = await fetchService(req,
            `${PAYMENT_SERVICE_URL}/receipts/${encodeURIComponent(req.user.sub)}`
        );

        const result = await response.json();
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting payment service for receipts:", error);
        return res.status(502).json({ error: "Payment service unavailable" });
    }
 });


app.get("/notification"/**/,authenticateTokenCookie, async (req, res) => {
    //*** 
    if (!req.user.sub) {
        res.status(401).json({ error: "Please log in to manage notifications" });
        return null;
    }

     try {
                 
        const response = await fetchService(req,`${NOTIFICATION_SERVICE_URL}/notification/${req.user.sub}`);
        const result = await response.json();
        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting notification service:", error);
        return res.status(502).json({ error: "Notification service unavailable" });
    }
    
});

app.delete("/notification/:notification_id"/**/,authenticateTokenCookie, async (req, res) => {

    console.log("CALLING DELETE NOTIFICATIONS");
    const userId= parseInt(req.user.sub);
    //const userId = requireNotificationUser(req, res);
    if (!userId) return;
    const notificationId = Number(req.params.notification_id);
    if (!Number.isSafeInteger(notificationId) || notificationId <= 0) {
        return res.status(400).json({ error: "Invalid notification ID" });
    }

    try {
        const response =await fetchService(req,
            `${NOTIFICATION_SERVICE_URL}/notification/${notificationId}`,

         { method: "DELETE",
           body: JSON.stringify({user_id: req.user.sub})

             }
        );

        const result = await response.json();

       console.log("DELETE RESSSSULT: ", result);

        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting payment service for receipts:", error);
        return res.status(502).json({ error: "Payment service unavailable" });
    }

});

app.get("/notification_preferences"/**/,authenticateTokenCookie, async (req, res) => {

   console.log("GETTING NOTIFACTION PREFERENCES SERVER!");
    //*** 
    if (!req.user.sub) {
        res.status(401).json({ error: "Please log in to manage notifications" });
        return null;
    }

 try {
        const response =await fetchService(req,
            `${NOTIFICATION_SERVICE_URL}/notification_preferences/${req.user.sub}`,
        );
       console.log("GET PREFERENCE RESPONSE: ", response);
        const result = await response.json();
       console.log("GET PREFERENCE RESSSSULT: ", result);

        return res.status(response.status).json(result);
    } catch (error) {
        console.error("Error contacting notification service:", error);
        return res.status(502).json({ error: "Notification service unavailable" });
    }
});

app.put("/notification_preferences/toggle"/**/,authenticateTokenCookie, async (req, res) => {

    const userId = req.user.sub;
    console.log ("TYPE: ",req.body.type);
    if (!userId) return;

     const response =await fetchService(req,
               `${NOTIFICATION_SERVICE_URL}/notification_preference/toggle/${encodeURIComponent(userId)}`,
       {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(req.body),
        }

        );
        const result= await response.json();
        return res.status(response.status).json(result);
});


app.delete("/notification_preferences"/**/,authenticateTokenCookie,async (req, res) => {
    const userId = req.user.sub;
   console.log ("DISABLING ALL");
    if (!userId) return;

     const response = await fetchService(req,
               `${NOTIFICATION_SERVICE_URL}/notification_preferences/${encodeURIComponent(userId)}`,
       {
            method: "DELETE",
        }

        );
        const result= await response.json();
        return res.status(response.status).json(result);
});

app.put("/notification_preferences/enable_all"/**/,authenticateTokenCookie, async (req, res) => {
    const userId = req.user.sub;
  
    if (!userId) return;
   console.log ("ENABLING ALL");

     const response = await fetchService(req,
               `${NOTIFICATION_SERVICE_URL}/notification_preferences/enable_all/${encodeURIComponent(userId)}`,
       {
            method: "PUT",
        }

        );
        const result= await response.json();
        return res.status(response.status).json(result);
});



app.get("/session_id" ,authenticateTokenCookie, async (req, res )=>{

    res.json({userId: req.user.sub })
 //res.json ({userId:req.user.sub});
    
})

const PORT = process.env.PORT || 3010;

app.listen(PORT, () => {
  console.log(`OK Server is running on http://localhost:${PORT}`);
});